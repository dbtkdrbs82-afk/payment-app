package kr.co.nxgsoft.payment;

import android.content.Intent;
import android.net.Uri;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** Opens the user's SMS app with a prefilled message. Never sends SMS directly. */
@CapacitorPlugin(name = "NxgSms")
public class NxgSmsPlugin extends Plugin {
    @PluginMethod
    public void compose(PluginCall call) {
        final String phone = call.getString("phone", "").trim();
        final String message = call.getString("message", "");
        if (!phone.matches("[0-9]{10,11}")) {
            call.reject("고객 휴대폰번호를 확인해주세요.");
            return;
        }
        if (message.trim().isEmpty()) {
            call.reject("문자 내용이 없습니다.");
            return;
        }
        getActivity().runOnUiThread(() -> {
            try {
                Intent intent = new Intent(Intent.ACTION_SENDTO);
                intent.setData(Uri.fromParts("smsto", phone, null));
                intent.putExtra("sms_body", message);
                getActivity().startActivity(intent);
                call.resolve();
            } catch (Exception error) {
                call.reject("문자 앱을 열 수 없습니다.", error);
            }
        });
    }

    /** Opens the Android share sheet with a temporary receipt PNG. */
    @PluginMethod
    public void shareReceiptImage(PluginCall call) {
        final String encoded = call.getString("image", "");
        if (encoded.isEmpty() || encoded.length() > 2796204) {
            call.reject("영수증 이미지 용량을 확인해주세요.");
            return;
        }
        getActivity().runOnUiThread(() -> {
            try {
                byte[] bytes = android.util.Base64.decode(encoded, android.util.Base64.DEFAULT);
                if (bytes.length < 33 || bytes.length > 2 * 1024 * 1024 ||
                    (bytes[0] & 255) != 137 || bytes[1] != 80 || bytes[2] != 78 || bytes[3] != 71) {
                    call.reject("PNG 영수증 이미지가 올바르지 않습니다.");
                    return;
                }
                java.io.File dir = new java.io.File(getContext().getCacheDir(), "nxg-receipts");
                if (!dir.exists() && !dir.mkdirs()) throw new java.io.IOException("cache directory");
                java.io.File[] previous = dir.listFiles();
                if (previous != null) {
                    for (java.io.File old : previous) {
                        if (old.isFile() && old.lastModified() < System.currentTimeMillis() - 86400000L) old.delete();
                    }
                }
                java.io.File file = java.io.File.createTempFile("receipt-", ".png", dir);
                try (java.io.FileOutputStream output = new java.io.FileOutputStream(file)) {
                    output.write(bytes);
                }
                Uri uri = androidx.core.content.FileProvider.getUriForFile(
                    getContext(), getContext().getPackageName() + ".fileprovider", file);
                Intent send = new Intent(Intent.ACTION_SEND);
                send.setType("image/png");
                send.putExtra(Intent.EXTRA_STREAM, uri);
                send.setClipData(android.content.ClipData.newUri(getContext().getContentResolver(), "NXG PICK", uri));
                send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                Intent chooser = Intent.createChooser(send, "영수증 공유");
                chooser.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                getActivity().startActivity(chooser);
                call.resolve();
            } catch (Exception error) {
                call.reject("영수증 이미지 공유창을 열지 못했습니다.", error);
            }
        });
    }
}
