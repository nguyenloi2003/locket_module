import { productionStore } from '../lib/store.mjs';
import { createHandler } from '../lib/handler.mjs';
export default async request => createHandler(productionStore())(request);
export const config = { path: ['/health', '/getFilters', '/v1/*', '/results/*', '/install/*', '/locket-photobooth-status', '/locket-photobooth-status/reset'] };
