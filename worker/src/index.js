// The Cloudflare Worker entry: the service with the compiled engine. See service.js.
import wasm from '../../target/wasm32-unknown-unknown/release/symbology.wasm';
import { createService } from './service.js';

export default createService({ wasm });
