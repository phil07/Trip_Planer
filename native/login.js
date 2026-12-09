// Anmeldung bei Google in der Android-App (Credential Manager). Wird mit esbuild gebündelt:
// npm run build:native  →  Trip-Planer/vendor/native-login.js. Nur in der App geladen (sync.js).
import { SocialLogin } from '@capgo/capacitor-social-login';

let ready = null;
const init = webClientId => (ready ??= SocialLogin.initialize({ google: { webClientId } }));
window.tpNativeLogin = {
    // webClientId ist die Web-Client-ID aus der Google Cloud Console (nicht die Android-ID).
    async accessToken(scope, webClientId) {
        await init(webClientId);
        const res = await SocialLogin.login({ provider: 'google', options: { scopes: [scope] } });
        const token = res?.result?.accessToken?.token;
        if (!token) throw new Error('Kein Zugriffstoken von Google');
        return token;
    },
    // Ohne Kontoauswahl: abgelaufenes Token mit dem bereits freigegebenen Konto still erneuern.
    async silentToken(scope, webClientId) {
        await init(webClientId);
        await SocialLogin.refresh({ provider: 'google', options: { scopes: [scope] } });
        const res = await SocialLogin.getAuthorizationCode({ provider: 'google' });
        if (!res?.accessToken) throw new Error('Kein Zugriffstoken (stille Erneuerung)');
        return res.accessToken;
    }
};
