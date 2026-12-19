
package kr.co.nxgsoft.payment;

import android.app.Activity;
import android.content.Intent;
import androidx.activity.result.ActivityResult;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.ActivityCallback;

@CapacitorPlugin(name = "NxgOcrTest")
public class NxgOcrTestPlugin extends Plugin {

    @PluginMethod
    public void scan(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            try {
                Intent intent = new Intent(
                    getActivity(), NxgOcrTestActivity.class
                );
                startActivityForResult(call, intent, "scanResult");
            } catch (Exception e) {
                call.reject("OCR 실행 실패");
            }
        });
    }

    @ActivityCallback
    private void scanResult(
        PluginCall call, ActivityResult result
    ) {
        if (call == null) return;

        JSObject output = new JSObject();

        if (result.getResultCode() != Activity.RESULT_OK ||
            result.getData() == null) {

            output.put("cancelled", true);

        } else {

            output.put("cardNumber",
                result.getData().getStringExtra("cardNumber"));

            output.put("expiry",
                result.getData().getStringExtra("expiry"));
        }

        call.resolve(output);
    }
}
