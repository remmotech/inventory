package com.remmotech.inventory;

import androidx.biometric.BiometricManager;
import androidx.biometric.BiometricPrompt;
import androidx.core.content.ContextCompat;
import androidx.fragment.app.FragmentActivity;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * App lock: unlock with the phone's fingerprint (or face, where the phone offers it) through
 * Android's own prompt. The app never sees the fingerprint; Android only says yes or no.
 */
@CapacitorPlugin(name = "AppLock")
public class AppLockPlugin extends Plugin {

    private static final int ALLOWED = BiometricManager.Authenticators.BIOMETRIC_WEAK;

    @PluginMethod
    public void isAvailable(PluginCall call) {
        int result = BiometricManager.from(getContext()).canAuthenticate(ALLOWED);
        JSObject r = new JSObject();
        r.put("available", result == BiometricManager.BIOMETRIC_SUCCESS);
        r.put("kind", "biometric");
        call.resolve(r);
    }

    @PluginMethod
    public void authenticate(PluginCall call) {
        final String title = call.getString("title", "Unlock");
        final String subtitle = call.getString("subtitle");

        getActivity().runOnUiThread(() -> {
            BiometricPrompt prompt = new BiometricPrompt(
                    (FragmentActivity) getActivity(),
                    ContextCompat.getMainExecutor(getContext()),
                    new BiometricPrompt.AuthenticationCallback() {
                        @Override
                        public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult result) {
                            call.resolve();
                        }

                        @Override
                        public void onAuthenticationError(int code, CharSequence message) {
                            // Cancelled, "Use PIN", too many tries…: the PIN pad takes over.
                            call.reject(String.valueOf(message), String.valueOf(code));
                        }
                        // onAuthenticationFailed: not recognised, Android lets them try again.
                    });

            BiometricPrompt.PromptInfo.Builder info = new BiometricPrompt.PromptInfo.Builder()
                    .setTitle(title)
                    .setNegativeButtonText("Use PIN")
                    .setAllowedAuthenticators(ALLOWED);
            if (subtitle != null) {
                info.setSubtitle(subtitle);
            }

            prompt.authenticate(info.build());
        });
    }
}
