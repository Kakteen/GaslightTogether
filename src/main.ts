import { mount } from 'svelte';
import App from './ui/App.svelte';
import './ui/styles.css';
import './ui/game.css';

mount(App, { target: document.getElementById('app')! });
