import { loadCatalog } from '../../src/domain/catalog.ts';
import { createMockModel, MODEL_VERSION } from './service.ts';
import type { MockMode } from './service.ts';

const mode = process.env.MODEL_MOCK_MODE ?? 'normal';
if (!['normal','unavailable','timeout','invalid-response'].includes(mode)) throw new Error('Invalid MODEL_MOCK_MODE');
const port = Number(process.env.MODEL_MOCK_PORT ?? 8000), delayMs = Number(process.env.MODEL_MOCK_DELAY_MS ?? 12000);
if (!Number.isInteger(port) || port < 1 || port > 65535 || !Number.isFinite(delayMs) || delayMs < 0) throw new Error('Invalid mock port/delay');
const host = process.env.MODEL_MOCK_HOST ?? '127.0.0.1';
const catalog = loadCatalog(), server = createMockModel(catalog, { mode: mode as MockMode, delayMs });
server.listen(port, host, () => console.log(`MOCK ONLY — ${MODEL_VERSION}; ${mode}; http://${host}:${port}; ${catalog.version}`));
for (const signal of ['SIGINT','SIGTERM']) process.on(signal, () => { server.close(); server.closeAllConnections(); });
