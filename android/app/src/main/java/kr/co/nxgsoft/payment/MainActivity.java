package kr.co.nxgsoft.payment;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(NxgTtsPlugin.class);
        registerPlugin(NxgSecureSessionPlugin.class);
        registerPlugin(NxgQrPlugin.class);
        registerPlugin(NxgSmsPlugin.class);
        registerPlugin(NxgPhoneSettingsPlugin.class);

        if ((getApplicationInfo().flags &
                android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0) {
            try {
                registerPlugin(
                    Class.forName(
                        "kr.co.nxgsoft.payment.NxgOcrTestPlugin"
                    ).asSubclass(com.getcapacitor.Plugin.class)
                );
            } catch (ClassNotFoundException ignored) {}
        }
        if ((getApplicationInfo().flags &
                android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) == 0) {
            registerPlugin(NxgOcrPlugin.class);
        }

        super.onCreate(savedInstanceState);
    }
}