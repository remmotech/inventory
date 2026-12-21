package com.remmotech.inventory;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** Gives the web app this phone's notification key (public half only). */
@CapacitorPlugin(name = "ChatPushKey")
public class ChatPushKeyPlugin extends Plugin {
    @PluginMethod
    public void getPublicKey(PluginCall call) {
        JSObject result = new JSObject();

        if (!ChatCrypto.supported()) {
            result.put("available", false);
            call.resolve(result);
            return;
        }

        try {
            result.put("available", true);
            result.put("jwk", ChatCrypto.publicJwk());
        } catch (Exception e) {
            result.put("available", false);
        }

        call.resolve(result);
    }
}
