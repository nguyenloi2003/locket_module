import { createService, productionStore } from '../lib/store.mjs';
export default async () => {
  await createService(productionStore()).cleanup();
  return new Response(null, { status: 204 });
};
