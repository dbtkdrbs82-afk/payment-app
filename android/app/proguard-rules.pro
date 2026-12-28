
-keepattributes *Annotation*,Signature,InnerClasses,EnclosingMethod,SourceFile,LineNumberTable

-keep class kr.co.nxgsoft.payment.** { *; }

-keep @interface com.getcapacitor.annotation.** { *; }
-keep @interface com.getcapacitor.PluginMethod { *; }
-keep @interface com.getcapacitor.NativePlugin { *; }

-keepclassmembers class com.getcapacitor.PluginHandle {
    *;
}

-keep class * extends com.getcapacitor.Plugin { *; }
