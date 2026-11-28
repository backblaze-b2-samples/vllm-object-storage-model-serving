"use client";

import { useEffect, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useTheme } from "next-themes";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { ServerConfigCard } from "./server-config-card";
import { DEFAULT_THEME, THEME_OPTIONS, normalizeTheme } from "@/lib/theme-preference";
import { settingsSchema, type SettingsValues } from "@/lib/settings-schema";
import {
  MAX_TOKENS_OPTIONS,
  PROMPT_PREFERENCES_DEFAULTS,
  TEMPERATURE_OPTIONS,
  loadPromptPreferences,
  savePromptPreferences,
} from "@/lib/prompt-preferences";

// Theme is owned by next-themes and applied for real. The prompt defaults
// prefill the playground on /serving and live in this browser only. The server
// card is read-only: serving configuration comes from the API's environment.
const defaultValues: SettingsValues = {
  ...PROMPT_PREFERENCES_DEFAULTS,
  theme: DEFAULT_THEME,
};

export function SettingsForm() {
  const [submitting, setSubmitting] = useState(false);
  const { setTheme, theme } = useTheme();
  const hydratedRef = useRef(false);
  const form = useForm<SettingsValues>({
    resolver: zodResolver(settingsSchema),
    defaultValues,
  });

  // Hydrate once, after next-themes has resolved the active theme on the client.
  useEffect(() => {
    if (hydratedRef.current || theme === undefined) return;
    hydratedRef.current = true;
    form.reset({ ...loadPromptPreferences(), theme: normalizeTheme(theme) });
  }, [form, theme]);

  const onSubmit = async (values: SettingsValues) => {
    setSubmitting(true);
    setTheme(values.theme);
    const stored = savePromptPreferences({
      defaultMaxTokens: values.defaultMaxTokens,
      defaultTemperature: values.defaultTemperature,
    });
    setSubmitting(false);
    if (stored) {
      toast.success("Preferences saved in this browser", {
        description: "Theme is applied now; the prompt form on Serving uses the new defaults.",
      });
    } else {
      toast.warning("Theme applied; prompt defaults not stored", {
        description: "Your browser blocked local storage, so the defaults won't persist.",
      });
    }
  };

  return (
    <div className="space-y-6">
      <Form {...form}>
        <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
          <Card>
            <CardHeader className="border-b border-border py-4 px-5">
              <CardTitle className="card-title">Appearance</CardTitle>
            </CardHeader>
            <CardContent className="p-5">
              <FormField
                control={form.control}
                name="theme"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Theme</FormLabel>
                    <FormControl>
                      <RadioGroup
                        onValueChange={field.onChange}
                        value={field.value}
                        className="flex gap-6"
                      >
                        {THEME_OPTIONS.map((t) => (
                          <label
                            key={t}
                            className="flex items-center gap-2 text-sm capitalize cursor-pointer"
                          >
                            <RadioGroupItem value={t} />
                            {t}
                          </label>
                        ))}
                      </RadioGroup>
                    </FormControl>
                    <FormDescription>
                      Applied when you save. The header toggle changes it too.
                    </FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="border-b border-border py-4 px-5">
              <CardTitle className="card-title">Prompt defaults</CardTitle>
            </CardHeader>
            <CardContent className="p-5 space-y-6">
              <FormField
                control={form.control}
                name="defaultMaxTokens"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Default max tokens</FormLabel>
                    <Select onValueChange={field.onChange} value={field.value}>
                      <FormControl>
                        <SelectTrigger className="w-40">
                          <SelectValue />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {MAX_TOKENS_OPTIONS.map((n) => (
                          <SelectItem key={n} value={n}>
                            {n}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FormDescription>
                      Prefills the prompt form. 64 keeps CPU answers quick.
                    </FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="defaultTemperature"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Default temperature</FormLabel>
                    <FormControl>
                      <RadioGroup
                        onValueChange={field.onChange}
                        value={field.value}
                        className="flex gap-6"
                      >
                        {TEMPERATURE_OPTIONS.map((t) => (
                          <label
                            key={t}
                            className="flex items-center gap-2 text-sm cursor-pointer"
                          >
                            <RadioGroupItem value={t} />
                            {t === "0.0" ? "0.0 (deterministic)" : "0.7 (varied)"}
                          </label>
                        ))}
                      </RadioGroup>
                    </FormControl>
                    <FormDescription>
                      0.0 makes two revisions easy to compare on the same prompt.
                    </FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </CardContent>
          </Card>

          <div className="flex items-center justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => form.reset(defaultValues)}>
              Reset
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? "Saving..." : "Save changes"}
            </Button>
          </div>
        </form>
      </Form>

      <ServerConfigCard />
    </div>
  );
}
