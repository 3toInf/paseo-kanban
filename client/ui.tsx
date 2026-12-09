import { createContext, useContext } from "react";
import type { PluginSurfaceProps } from "@getpaseo/plugin/client";
import { Pressable, Text, TextInput, View } from "react-native";
export const Colors = createContext<
  PluginSurfaceProps["theme"]["colors"] | null
>(null);
export function useColors() {
  const c = useContext(Colors);
  if (!c) throw Error("Missing theme");
  return c;
}
export function Label({
  children,
  strong = false,
}: {
  children: React.ReactNode;
  strong?: boolean;
}) {
  const c = useColors();
  return (
    <Text
      selectable
      style={{ color: c.foreground, fontWeight: strong ? "700" : "400" }}
    >
      {children}
    </Text>
  );
}
export function Button({
  label,
  onPress,
  selected = false,
  disabled = false,
}: {
  label: string;
  onPress: () => void;
  selected?: boolean;
  disabled?: boolean;
}) {
  const c = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={{
        alignSelf: "flex-start",
        paddingVertical: 7,
        paddingHorizontal: 10,
        borderRadius: 6,
        backgroundColor: selected ? c.accent : c.surface1,
        opacity: disabled ? 0.45 : 1,
      }}
    >
      <Text style={{ color: selected ? c.accentForeground : c.foreground }}>
        {label}
      </Text>
    </Pressable>
  );
}
export function Field({
  label,
  value,
  onChange,
  multi = false,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  multi?: boolean;
}) {
  const c = useColors();
  return (
    <TextInput
      accessibilityLabel={label}
      placeholder={label}
      placeholderTextColor={c.foregroundMuted}
      value={value}
      onChangeText={onChange}
      multiline={multi}
      style={{
        padding: 8,
        minHeight: 38,
        borderWidth: 1,
        borderColor: c.border,
        borderRadius: 6,
        color: c.foreground,
      }}
    />
  );
}
export function Row({ children }: { children: React.ReactNode }) {
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
      {children}
    </View>
  );
}
export async function pages<T>(
  fetch: (
    cursor?: string,
  ) => Promise<{ entries: T[]; pageInfo: { nextCursor: string | null } }>,
) {
  const out: T[] = [];
  let cursor: string | undefined;
  do {
    const page = await fetch(cursor);
    out.push(...page.entries);
    cursor = page.pageInfo.nextCursor ?? undefined;
  } while (cursor);
  return out;
}
