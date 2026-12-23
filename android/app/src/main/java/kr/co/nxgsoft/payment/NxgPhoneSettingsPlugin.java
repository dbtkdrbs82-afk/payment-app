package kr.co.nxgsoft.payment;

import android.Manifest;
import android.app.ActivityManager;
import android.app.AlertDialog;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "NxgPhoneSettings")
public class NxgPhoneSettingsPlugin extends Plugin {

    private static final String CHANNEL = "nxg_orders_high";
    private boolean returningFromSettings = false;
    private AlertDialog dialog;

    private Intent appInfo() {
        return new Intent(
            Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
            Uri.parse("package:" + getContext().getPackageName())
        );
    }

    private Intent notificationSettings(boolean channel) {
        if (Build.VERSION.SDK_INT >= 26) {
            Intent intent = new Intent(
                channel
                    ? Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS
                    : Settings.ACTION_APP_NOTIFICATION_SETTINGS
            );

            intent.putExtra(
                Settings.EXTRA_APP_PACKAGE,
                getContext().getPackageName()
            );

            if (channel) {
                intent.putExtra(
                    Settings.EXTRA_CHANNEL_ID,
                    CHANNEL
                );
            }

            return intent;
        }

        return appInfo();
    }

    private void launch(Intent intent) {
        try {
            returningFromSettings = true;
            getActivity().startActivity(intent);
        } catch (Exception e) {
            try {
                getActivity().startActivity(appInfo());
            } catch (Exception ignored) {
                returningFromSettings = false;
                showSettings();
            }
        }
    }

    private void showSettings() {
        if (getActivity().isFinishing()) return;

        if (dialog != null && dialog.isShowing()) {
            dialog.dismiss();
        }

        NotificationManager nm =
            (NotificationManager) getContext()
                .getSystemService(Context.NOTIFICATION_SERVICE);

        boolean notifications =
            nm != null && nm.areNotificationsEnabled();

        boolean camera =
            getContext().checkSelfPermission(
                Manifest.permission.CAMERA
            ) == PackageManager.PERMISSION_GRANTED;

        NotificationChannel channel = null;

        if (Build.VERSION.SDK_INT >= 26 && nm != null) {
            channel = nm.getNotificationChannel(CHANNEL);
        }

        final boolean hasChannel = channel != null;

        boolean sound =
            notifications &&
            channel != null &&
            channel.getImportance()
                >= NotificationManager.IMPORTANCE_HIGH &&
            channel.getSound() != null;

        ActivityManager am =
            (ActivityManager) getContext()
                .getSystemService(Context.ACTIVITY_SERVICE);

        boolean restricted =
            Build.VERSION.SDK_INT >= 28 &&
            am != null &&
            am.isBackgroundRestricted();

        String[] items = {
            "결제·주문 알림  |  " +
                (notifications ? "허용됨" : "켜기"),

            "알림 소리·팝업  |  " +
                (sound ? "설정됨" : "설정 확인"),

            "배터리·백그라운드  |  " +
                (restricted ? "제한 해제 확인" : "설정 확인"),

            "카메라 권한(OCR)  |  " +
                (camera ? "허용됨" : "권한 설정"),

            "앱 전체 권한 설정",
            "알림 수신 테스트"
        };

        dialog = new AlertDialog.Builder(getActivity())
            .setTitle("휴대폰 필수 설정")
            .setItems(items, (d, which) -> {

                if (which == 0) {
                    launch(notificationSettings(false));

                } else if (which == 1) {
                    launch(notificationSettings(hasChannel));

                } else if (which == 2) {
                    new AlertDialog.Builder(getActivity())
                        .setTitle("배터리 설정")
                        .setMessage(
                            "앱 정보에서 배터리를 누른 후 " +
                            "백그라운드 사용 제한을 확인해 주세요."
                        )
                        .setPositiveButton(
                            "설정 열기",
                            (x, y) -> launch(appInfo())
                        )
                        .setNegativeButton(
                            "돌아가기",
                            (x, y) -> showSettings()
                        )
                        .show();

                } else if (which == 3) {
                    new AlertDialog.Builder(getActivity())
                        .setTitle("카메라 권한")
                        .setMessage(
                            "앱 정보에서 권한 → 카메라 → " +
                            "앱 사용 중에만 허용을 선택해 주세요."
                        )
                        .setPositiveButton(
                            "설정 열기",
                            (x, y) -> launch(appInfo())
                        )
                        .setNegativeButton(
                            "돌아가기",
                            (x, y) -> showSettings()
                        )
                        .show();

                } else if (which == 5) {
                    notifyListeners(
                        "testRequested",
                        new com.getcapacitor.JSObject()
                    );
                } else {
                    launch(appInfo());
                }

            })
            .setNegativeButton("닫기", null)
            .create();

        dialog.show();
    }

    @PluginMethod
    public void open(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            try {
                showSettings();
                call.resolve();
            } catch (Exception e) {
                call.reject("설정창 실행 실패");
            }
        });
    }

    @Override
    protected void handleOnResume() {
        super.handleOnResume();

        if (returningFromSettings) {
            returningFromSettings = false;
            getActivity().runOnUiThread(
                this::showSettings
            );
        }
    }
}
