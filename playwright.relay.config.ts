import base from './playwright.config';
export default { ...base, testMatch: /camera\.spec/, webServer: { ...base.webServer, command: 'npm run build && npx cross-env PORT=4310 RELAXED_LIMITS=1 ICE_RELAY_ONLY=1 TURN_URLS=turn:127.0.0.1:3478 TURN_USERNAME=test TURN_CREDENTIAL=secret tsx server/index.ts' } };
