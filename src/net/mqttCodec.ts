const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

export type MqttPacket =
  | { type: 'connack'; sessionPresent: boolean; returnCode: number }
  | { type: 'publish'; topic: string; payload: Uint8Array }
  | { type: 'suback'; packetId: number }
  | { type: 'pingresp' }
  | { type: 'other'; packetType: number };

function encodeString(value: string): Uint8Array<ArrayBuffer> {
  const utf8 = textEncoder.encode(value);
  const out = new Uint8Array(new ArrayBuffer(2 + utf8.length));
  out[0] = (utf8.length >> 8) & 0xff;
  out[1] = utf8.length & 0xff;
  out.set(utf8, 2);
  return out;
}

function encodeRemainingLength(length: number): number[] {
  const bytes: number[] = [];
  let x = length;
  do {
    let encodedByte = x % 128;
    x = Math.floor(x / 128);
    if (x > 0) encodedByte |= 128;
    bytes.push(encodedByte);
  } while (x > 0);
  return bytes;
}

function concatBytes(chunks: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const out = new Uint8Array(new ArrayBuffer(total));
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

function buildPacket(headerByte: number, bodyChunks: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const body = concatBytes(bodyChunks);
  const rem = encodeRemainingLength(body.length);
  const out = new Uint8Array(new ArrayBuffer(1 + rem.length + body.length));
  out[0] = headerByte;
  out.set(rem, 1);
  out.set(body, 1 + rem.length);
  return out;
}

export function encodeMqttConnect(clientId: string, keepAliveSec = 30): Uint8Array<ArrayBuffer> {
  const protocolName = encodeString('MQTT');
  const flags = new Uint8Array([
    0x04, // protocol level 4 (MQTT 3.1.1)
    0x02, // clean session
    (keepAliveSec >> 8) & 0xff,
    keepAliveSec & 0xff,
  ]);
  const clientBytes = encodeString(clientId.slice(0, 48));
  return buildPacket(0x10, [protocolName, flags, clientBytes]);
}

export function encodeMqttSubscribe(packetId: number, topic: string): Uint8Array<ArrayBuffer> {
  const header = new Uint8Array([(packetId >> 8) & 0xff, packetId & 0xff]);
  const topicBytes = encodeString(topic);
  const qos = new Uint8Array([0x00]); // QoS 0
  return buildPacket(0x82, [header, topicBytes, qos]);
}

export function encodeMqttPublish(
  topic: string,
  payload: Uint8Array | string,
): Uint8Array<ArrayBuffer> {
  const topicBytes = encodeString(topic);
  const payloadBytes = typeof payload === 'string' ? textEncoder.encode(payload) : payload;
  return buildPacket(0x30, [topicBytes, payloadBytes]);
}

export function encodeMqttPingReq(): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(new ArrayBuffer(2));
  out[0] = 0xc0;
  out[1] = 0x00;
  return out;
}

export function encodeMqttDisconnect(): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(new ArrayBuffer(2));
  out[0] = 0xe0;
  out[1] = 0x00;
  return out;
}

export function decodeMqttPackets(buffer: Uint8Array): { packets: MqttPacket[]; rest: Uint8Array } {
  const packets: MqttPacket[] = [];
  let offset = 0;

  while (offset + 2 <= buffer.length) {
    const header = buffer[offset]!;
    const packetType = (header >> 4) & 0x0f;

    let multiplier = 1;
    let remainingLength = 0;
    let lenBytes = 0;
    let completeHeader = false;

    for (let i = 1; i <= 4 && offset + i < buffer.length; i += 1) {
      const encodedByte = buffer[offset + i]!;
      remainingLength += (encodedByte & 127) * multiplier;
      lenBytes = i;
      if ((encodedByte & 128) === 0) {
        completeHeader = true;
        break;
      }
      multiplier *= 128;
    }

    if (!completeHeader) break;
    const totalLength = 1 + lenBytes + remainingLength;
    if (offset + totalLength > buffer.length) break;

    const bodyStart = offset + 1 + lenBytes;
    const bodyEnd = bodyStart + remainingLength;

    if (packetType === 2 && remainingLength >= 2) {
      packets.push({
        type: 'connack',
        sessionPresent: (buffer[bodyStart]! & 0x01) === 1,
        returnCode: buffer[bodyStart + 1]!,
      });
    } else if (packetType === 3 && remainingLength >= 2) {
      const topicLen = (buffer[bodyStart]! << 8) | buffer[bodyStart + 1]!;
      const topicStart = bodyStart + 2;
      const topicEnd = topicStart + topicLen;
      if (topicEnd <= bodyEnd) {
        const qos = (header >> 1) & 0x03;
        const payloadStart = qos > 0 ? topicEnd + 2 : topicEnd;
        if (payloadStart <= bodyEnd) {
          packets.push({
            type: 'publish',
            topic: textDecoder.decode(buffer.subarray(topicStart, topicEnd)),
            payload: buffer.slice(payloadStart, bodyEnd),
          });
        }
      }
    } else if (packetType === 9 && remainingLength >= 2) {
      packets.push({
        type: 'suback',
        packetId: (buffer[bodyStart]! << 8) | buffer[bodyStart + 1]!,
      });
    } else if (packetType === 13) {
      packets.push({ type: 'pingresp' });
    } else {
      packets.push({ type: 'other', packetType });
    }

    offset += totalLength;
  }

  return {
    packets,
    rest: offset < buffer.length ? buffer.slice(offset) : new Uint8Array(0),
  };
}
