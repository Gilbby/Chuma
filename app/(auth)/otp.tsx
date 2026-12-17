import React, { useEffect, useRef, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  Pressable,
  KeyboardAvoidingView,
  Platform,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter, useLocalSearchParams } from "expo-router";
import { Button } from "@/src/components/ui/Button";
import { ScreenHeader } from "@/src/components/common/ScreenHeader";
import { useTheme } from "@/src/theme/ThemeContext";
import { verifyOtp, requestOtp } from "@/src/services/auth";
import { setPendingOnboarding, clearPendingOnboarding } from "@/src/utils/onboarding";

const LEN = 6;

export default function Otp() {
  const { colors } = useTheme();
  const router = useRouter();
  const { mode: rawMode, phone: rawPhone } = useLocalSearchParams<{
    mode: "signup" | "signin";
    phone: string;
  }>();
  const mode = rawMode ?? "signup";
  const phone = rawPhone ?? "";
  const [code, setCode] = useState<string[]>(Array(LEN).fill(""));
  const refs = useRef<(React.ComponentRef<typeof TextInput> | null)[]>([]);
  const [seconds, setSeconds] = useState(30);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [resending, setResending] = useState(false);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    if (seconds <= 0) return;
    const t = setTimeout(() => setSeconds((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [seconds]);

  const onVerify = async (submitCode?: string) => {
    const codeStr = submitCode ?? code.join("");
    if (codeStr.length !== LEN) return;
    setLoading(true);
    setError("");
    setNotice("");
    try {
      const res = await verifyOtp(phone, codeStr, mode);
      // Signup asks for a display name, then a PIN - that is the whole of it.
      // KYC is never part of signing up; it is asked for once, at Create group,
      // because founding a group charges the K100 fee and makes you Chairperson.
      const dest =
        res.next === "tabs"
          ? "/(tabs)"
          : res.next === "name"
            // Signing in with a pre-name-step account: they already have a PIN,
            // so the name screen returns them to the app, not to PIN setup.
            ? mode === "signin"
              ? "/name?return=tabs"
              : "/name"
            : "/pin";
      // The token is already stored, so from here on a killed app would
      // otherwise restore straight into the tabs with onboarding half done.
      if (dest === "/(tabs)") await clearPendingOnboarding();
      else await setPendingOnboarding(dest);
      router.replace(dest as never);
    } catch (e: any) {
      setError("Incorrect or expired code");
      setCode(Array(LEN).fill(""));
      refs.current[0]?.focus();
    } finally {
      setLoading(false);
    }
  };

  const setAt = (i: number, v: string) => {
    let digits = v.replace(/\D/g, "");
    const next = [...code];
    let start = i;

    if (digits.length >= LEN) {
      // A whole code pasted or autofilled into any box fills every box. The
      // box's own old digit may ride along in front, so keep the last LEN.
      digits = digits.slice(-LEN);
      start = 0;
    } else if (digits.length > 1 && code[i]) {
      // Typing into a box that already has a digit gives "old+new" (or
      // "new+old", depending on the cursor): drop the old one.
      if (digits.startsWith(code[i])) digits = digits.slice(1);
      else if (digits.endsWith(code[i])) digits = digits.slice(0, -1);
    }

    if (!digits) {
      next[i] = "";
      setCode(next);
      return;
    }

    // One digit fills this box; a partial paste spreads across the next ones.
    const chars = digits.slice(0, LEN - start).split("");
    chars.forEach((ch, k) => {
      next[start + k] = ch;
    });
    setCode(next);

    const last = start + chars.length - 1;
    if (next.every((c) => c !== "")) {
      refs.current[last]?.blur();
      setTimeout(() => onVerify(next.join("")), 300);
    } else {
      refs.current[Math.min(last + 1, LEN - 1)]?.focus();
    }
  };

  // Ask the server for a fresh SMS. Only the newest code verifies, so the
  // boxes are cleared: a half-typed old code would just fail.
  const onResend = async () => {
    if (resending) return;
    setResending(true);
    setError("");
    setNotice("");
    try {
      const res = await requestOtp(phone, mode);
      if (res.devCode) console.log("DEV OTP:", res.devCode);
      setCode(Array(LEN).fill(""));
      setSeconds(30);
      setNotice("We sent you a new code.");
      refs.current[0]?.focus();
    } catch (e: any) {
      // e.g. the server's per-number limit ("Too many codes requested...")
      setError(e.message || "Could not send a new code. Please try again.");
    } finally {
      setResending(false);
    }
  };

  const onKey = (i: number, key: string) => {
    if (key === "Backspace" && !code[i] && i > 0) {
      refs.current[i - 1]?.focus();
    }
  };

  const filled = code.every((c) => c !== "");

  const title = mode === "signin" ? "Enter your code" : "Verify your number";
  const subtitle = `We sent a ${mode === "signin" ? "sign-in" : "verification"} code to ${phone}`;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }} testID="otp-screen">
      <ScreenHeader title="" />
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
      >
        <View style={styles.content}>
          <Text style={[styles.title, { color: colors.textMain }]}>{title}</Text>
          <Text style={[styles.sub, { color: colors.textMuted }]}>{subtitle}</Text>

          <View style={styles.boxes}>
            {code.map((c, i) => (
              <TextInput
                key={i}
                ref={(r) => {
                  refs.current[i] = r;
                }}
                value={c}
                onChangeText={(v) => setAt(i, v)}
                onKeyPress={({ nativeEvent }) => onKey(i, nativeEvent.key)}
                keyboardType="number-pad"
                // No maxLength: it would cut a pasted code down to one digit
                // before setAt sees it. setAt keeps each box to one digit.
                // The first box offers the SMS code (Android keyboard / iOS
                // "From Messages"); setAt spreads it across all six.
                autoComplete={i === 0 ? "sms-otp" : "off"}
                textContentType={i === 0 ? "oneTimeCode" : "none"}
                editable={!loading}
                testID={`otp-input-${i}`}
                style={[
                  styles.box,
                  {
                    color: colors.textMain,
                    backgroundColor: colors.surface,
                    borderColor: c ? colors.primary : colors.border,
                  },
                ]}
              />
            ))}
          </View>

          <View style={styles.resend}>
            {seconds > 0 ? (
              <Text style={[styles.resendText, { color: colors.textMuted }]}>
                Resend code in 0:{seconds.toString().padStart(2, "0")}
              </Text>
            ) : (
              <Pressable
                onPress={onResend}
                disabled={resending || loading}
                testID="resend-otp-btn"
              >
                <Text
                  style={[
                    styles.resendText,
                    { color: resending ? colors.textMuted : colors.primary, fontWeight: "700" },
                  ]}
                >
                  {resending ? "Sending..." : "Resend code"}
                </Text>
              </Pressable>
            )}
          </View>

          {error ? (
            <Text style={[styles.errorText, { color: colors.danger }]}>{error}</Text>
          ) : notice ? (
            <Text style={[styles.errorText, { color: colors.textMuted }]}>{notice}</Text>
          ) : null}

          <View style={{ flex: 1 }} />

          <Button
            label="Verify"
            disabled={!filled}
            loading={loading}
            onPress={onVerify}
            testID="otp-verify-btn"
          />
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  content: { flex: 1, paddingHorizontal: 24, paddingBottom: 24 },
  title: { fontSize: 28, fontWeight: "700", letterSpacing: -0.4 },
  sub: { fontSize: 15, marginTop: 8, lineHeight: 22 },
  boxes: { flexDirection: "row", justifyContent: "space-between", marginTop: 36 },
  box: {
    width: 48,
    height: 60,
    borderRadius: 14,
    borderWidth: 1.5,
    textAlign: "center",
    fontSize: 22,
    fontWeight: "700",
  },
  resend: { marginTop: 20, alignItems: "center" },
  resendText: { fontSize: 13 },
  errorText: { fontSize: 13, textAlign: "center", marginTop: 14, fontWeight: "500" },
});
