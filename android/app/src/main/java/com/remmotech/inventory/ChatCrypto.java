package com.remmotech.inventory;

import android.os.Build;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;

import org.json.JSONObject;

import java.math.BigInteger;
import java.nio.charset.StandardCharsets;
import java.security.KeyFactory;
import java.security.KeyPairGenerator;
import java.security.KeyStore;
import java.security.PrivateKey;
import java.security.PublicKey;
import java.security.interfaces.ECPublicKey;
import java.security.spec.ECGenParameterSpec;
import java.security.spec.ECPoint;
import java.security.spec.ECPublicKeySpec;

import javax.crypto.Cipher;
import javax.crypto.KeyAgreement;
import javax.crypto.Mac;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;

/**
 * End-to-end chat notifications. This phone has its own P-256 key in Android's Keystore
 * (the private half can't be read out). Senders lock each message's key for it, exactly as
 * the web app does for a device: ECDH → HKDF-SHA-256 (salt 32 zero bytes, info
 * "remmo-chat-v1") → AES-256-GCM. Only this phone can unlock it.
 */
final class ChatCrypto {
    private static final String ALIAS = "remmo-chat-push";
    private static final byte[] INFO = "remmo-chat-v1".getBytes(StandardCharsets.UTF_8);

    private ChatCrypto() {}

    /** Key agreement inside the Keystore needs Android 12 (API 31). */
    static boolean supported() {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.S;
    }

    private static KeyStore store() throws Exception {
        KeyStore ks = KeyStore.getInstance("AndroidKeyStore");
        ks.load(null);
        return ks;
    }

    /** This phone's public key as a JWK (the same shape the web app sends). */
    static String publicJwk() throws Exception {
        KeyStore ks = store();

        if (!ks.containsAlias(ALIAS)) {
            KeyPairGenerator gen = KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_EC, "AndroidKeyStore");
            gen.initialize(new KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_AGREE_KEY)
                    .setAlgorithmParameterSpec(new ECGenParameterSpec("secp256r1"))
                    .build());
            gen.generateKeyPair();
        }

        ECPublicKey pub = (ECPublicKey) ks.getCertificate(ALIAS).getPublicKey();
        JSONObject jwk = new JSONObject();
        jwk.put("kty", "EC");
        jwk.put("crv", "P-256");
        jwk.put("x", b64url(fixed(pub.getW().getAffineX())));
        jwk.put("y", b64url(fixed(pub.getW().getAffineY())));

        return jwk.toString();
    }

    /** Unlock a message: its key (k, locked with kiv) for this phone, then the text. */
    static String decrypt(String fromJwk, String k, String kiv, String ct, String iv) throws Exception {
        KeyStore ks = store();
        PrivateKey mine = (PrivateKey) ks.getKey(ALIAS, null);
        ECPublicKey myPub = (ECPublicKey) ks.getCertificate(ALIAS).getPublicKey();

        if (mine == null) {
            throw new IllegalStateException("no key");
        }

        JSONObject jwk = new JSONObject(fromJwk);
        ECPoint point = new ECPoint(
                new BigInteger(1, unb64url(jwk.getString("x"))),
                new BigInteger(1, unb64url(jwk.getString("y"))));
        PublicKey theirs = KeyFactory.getInstance("EC")
                .generatePublic(new ECPublicKeySpec(point, myPub.getParams()));

        KeyAgreement agree = KeyAgreement.getInstance("ECDH", "AndroidKeyStore");
        agree.init(mine);
        agree.doPhase(theirs, true);
        byte[] wrapKey = hkdf(agree.generateSecret());

        byte[] messageKey = aesGcm(wrapKey, b64(kiv), b64(k));
        byte[] text = aesGcm(messageKey, b64(iv), b64(ct));

        return new String(text, StandardCharsets.UTF_8);
    }

    /** HKDF-SHA-256 (RFC 5869) with 32 zero bytes of salt: 32 bytes out. */
    static byte[] hkdf(byte[] ikm) throws Exception {
        Mac mac = Mac.getInstance("HmacSHA256");
        mac.init(new SecretKeySpec(new byte[32], "HmacSHA256"));
        byte[] prk = mac.doFinal(ikm);

        mac.init(new SecretKeySpec(prk, "HmacSHA256"));
        mac.update(INFO);
        mac.update((byte) 1);

        return mac.doFinal();
    }

    static byte[] aesGcm(byte[] key, byte[] iv, byte[] data) throws Exception {
        Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.DECRYPT_MODE, new SecretKeySpec(key, "AES"), new GCMParameterSpec(128, iv));

        return c.doFinal(data);
    }

    private static byte[] fixed(BigInteger n) {
        byte[] raw = n.toByteArray();
        byte[] out = new byte[32];
        int len = Math.min(raw.length, 32);
        System.arraycopy(raw, raw.length - len, out, 32 - len, len);

        return out;
    }

    private static String b64url(byte[] b) {
        return Base64.encodeToString(b, Base64.URL_SAFE | Base64.NO_PADDING | Base64.NO_WRAP);
    }

    private static byte[] unb64url(String s) {
        return Base64.decode(s, Base64.URL_SAFE | Base64.NO_PADDING | Base64.NO_WRAP);
    }

    private static byte[] b64(String s) {
        return Base64.decode(s, Base64.DEFAULT);
    }
}
