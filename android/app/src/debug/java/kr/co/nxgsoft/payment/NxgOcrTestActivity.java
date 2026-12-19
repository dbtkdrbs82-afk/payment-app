package kr.co.nxgsoft.payment;

import android.Manifest;
import android.os.Bundle;
import android.os.SystemClock;
import android.content.pm.PackageManager;
import android.media.Image;
import android.util.Size;
import android.view.WindowManager;
import android.widget.LinearLayout;
import android.widget.TextView;

import androidx.activity.ComponentActivity;
import androidx.camera.core.*;
import androidx.camera.lifecycle.ProcessCameraProvider;
import androidx.camera.view.PreviewView;
import androidx.core.content.ContextCompat;

import com.google.mlkit.vision.common.InputImage;
import com.google.mlkit.vision.text.TextRecognition;
import com.google.mlkit.vision.text.TextRecognizer;
import com.google.mlkit.vision.text.latin.TextRecognizerOptions;

import java.util.concurrent.Executors;
import java.util.concurrent.ExecutorService;

public class NxgOcrTestActivity extends ComponentActivity {

    private PreviewView preview;
    private TextView result;
    private ImageAnalysis analysis;

    private String previous = "";
    private int matches = 0;
    private boolean completed = false;

    private boolean isValidCardNumber(String number) {
        if (!number.matches("[0-9]{16}")) return false;
        if (number.matches("(.)\\1{15}")) return false;

        int sum = 0;

        for (int i = 0; i < number.length(); i++) {
            int digit = number.charAt(i) - '0';

            if (i % 2 == 0) {
                digit *= 2;
                if (digit > 9) digit -= 9;
            }

            sum += digit;
        }

        return sum % 10 == 0;
    }

    private String extractTestCard(String text) {
        java.util.Set<String> numbers = new java.util.HashSet<>();

        java.util.regex.Matcher n =
            java.util.regex.Pattern.compile(
                "(?<![0-9])(?:[0-9]{4}[\\s-]*){3}[0-9]{4}(?![0-9])"
            ).matcher(text);

        while (n.find()) {
            String value = n.group().replaceAll("[^0-9]", "");

            if (isValidCardNumber(value)) {
                numbers.add(value);
            }
        }

        java.util.Set<String> dates = new java.util.HashSet<>();

        java.util.regex.Matcher d =
            java.util.regex.Pattern.compile(
                "(?<![0-9])(0[1-9]|1[0-2])\\s*/\\s*([0-9]{2})(?![0-9])"
            ).matcher(text);

        while (d.find()) {
            dates.add(d.group(1) + "/" + d.group(2));
        }

        if (numbers.size() != 1 || dates.size() != 1) {
            return "";
        }

        return numbers.iterator().next() + "|" +
            dates.iterator().next();
    }

    private final ExecutorService executor =
        Executors.newSingleThreadExecutor();

    private final TextRecognizer recognizer =
        TextRecognition.getClient(
            TextRecognizerOptions.DEFAULT_OPTIONS
        );

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);

        getWindow().addFlags(
            WindowManager.LayoutParams.FLAG_SECURE
        );

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setPadding(16, 24, 16, 24);

        root.setOnApplyWindowInsetsListener((v, insets) -> {
            v.setPadding(
                16,
                16 + insets.getSystemWindowInsetTop(),
                16,
                16 + insets.getSystemWindowInsetBottom()
            );
            return insets;
        });

        TextView title = new TextView(this);
        title.setText("GOOGLE ML KIT OCR TEST");
        title.setTextSize(22);

        preview = new PreviewView(this);
        preview.setImplementationMode(
            PreviewView.ImplementationMode.COMPATIBLE
        );

        result = new TextView(this);
        result.setTextSize(18);
        result.setMinLines(4);
        result.setText("테스트용 카드를 카메라에 비춰주세요.");

        root.addView(title);
        root.addView(preview,
            new LinearLayout.LayoutParams(-1, 0, 1));
        root.addView(result);

        setContentView(root);

        if (checkSelfPermission(Manifest.permission.CAMERA)
                == PackageManager.PERMISSION_GRANTED) {
            startCamera();
        } else {
            requestPermissions(
                new String[]{Manifest.permission.CAMERA}, 101
            );
        }
    }

    @Override
    public void onRequestPermissionsResult(
        int requestCode, String[] permissions, int[] grants
    ) {
        super.onRequestPermissionsResult(
            requestCode, permissions, grants
        );

        if (requestCode == 101 && grants.length > 0
                && grants[0] == PackageManager.PERMISSION_GRANTED) {
            startCamera();
        }
    }

    private void startCamera() {
        var future = ProcessCameraProvider.getInstance(this);

        future.addListener(() -> {
            if (isDestroyed()) return;

            try {
                ProcessCameraProvider provider = future.get();

                Preview cameraPreview =
                    new Preview.Builder().build();

                cameraPreview.setSurfaceProvider(
                    preview.getSurfaceProvider()
                );

                analysis = new ImageAnalysis.Builder()
                    .setTargetResolution(new Size(1280, 720))
                    .setBackpressureStrategy(
                        ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST
                    )
                    .build();

                analysis.setAnalyzer(executor, this::analyze);

                provider.unbindAll();

                provider.bindToLifecycle(
                    this,
                    CameraSelector.DEFAULT_BACK_CAMERA,
                    cameraPreview,
                    analysis
                );

            } catch (Exception e) {
                result.setText("카메라 실행 실패");
            }

        }, ContextCompat.getMainExecutor(this));
    }

    @ExperimentalGetImage
    private void analyze(ImageProxy proxy) {
        Image image = proxy.getImage();

        if (image == null || isDestroyed() || isFinishing()) {
            proxy.close();
            return;
        }

        long start = SystemClock.elapsedRealtime();

        try {
            InputImage input = InputImage.fromMediaImage(
                image,
                proxy.getImageInfo().getRotationDegrees()
            );

            recognizer.process(input)
                .addOnCompleteListener(
                    ContextCompat.getMainExecutor(this),
                    task -> {
                        try {
                            if (task.isSuccessful() && !isDestroyed()) {
                                long ms = SystemClock.elapsedRealtime() - start;

                                String text = task.getResult().getText();

                                if (completed || isFinishing()) return;

    String current = extractTestCard(text);

    if (current.isEmpty()) {
        previous = "";
        matches = 0;
        result.setText("카드번호 및 유효기간 인식 중");
        return;
    }

    matches = current.equals(previous) ? matches + 1 : 1;
    previous = current;

    result.setText("인식 시간: " + ms + "ms");

    if (matches >= 2) {
        completed = true;

        String[] parts = current.split("\\|");

        android.content.Intent data =
            new android.content.Intent();

        data.putExtra("cardNumber", parts[0]);
        data.putExtra("expiry", parts[1]);

        previous = "";

        setResult(RESULT_OK, data);
        finish();
    }
                            }
                        } finally {
                            proxy.close();
                        }
                    }
                );

        } catch (Exception e) {
            proxy.close();
        }
    }

    @Override
    protected void onDestroy() {
        if (analysis != null) analysis.clearAnalyzer();
        recognizer.close();
        executor.shutdown();
        super.onDestroy();
    }
}