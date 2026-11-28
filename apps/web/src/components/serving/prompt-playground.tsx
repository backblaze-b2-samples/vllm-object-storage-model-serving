"use client";

import { useEffect } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Send } from "lucide-react";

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
import { Textarea } from "@/components/ui/textarea";
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import {
  MAX_TOKENS_OPTIONS,
  TEMPERATURE_OPTIONS,
  loadPromptPreferences,
  saveLastPrompt,
} from "@/lib/prompt-preferences";
import { useSendPrompt, useServing } from "@/lib/queries";
import { shortRevision } from "@/lib/revision-format";
import { promptSchema, type PromptValues } from "@/lib/settings-schema";

/** Prompt the OpenAI-compatible API and show which revision answered. */
export function PromptPlayground() {
  const { data: serving } = useServing();
  const ready = serving?.state === "ready";
  const form = useForm<PromptValues>({
    resolver: zodResolver(promptSchema),
    defaultValues: { prompt: "", max_tokens: "64", temperature: "0.0" },
  });
  const send = useSendPrompt((result) => {
    saveLastPrompt({
      prompt: form.getValues("prompt"),
      text: result.text,
      model: result.model,
      revision: result.revision,
      latency_ms: result.latency_ms,
      answered_at: new Date().toISOString(),
    });
  });

  // Prefill the finite fields from the Settings page defaults (this browser).
  useEffect(() => {
    const prefs = loadPromptPreferences();
    form.setValue("max_tokens", prefs.defaultMaxTokens);
    form.setValue("temperature", prefs.defaultTemperature);
  }, [form]);

  const onSubmit = (values: PromptValues) =>
    send.mutate({
      prompt: values.prompt,
      max_tokens: Number(values.max_tokens),
      temperature: Number(values.temperature),
    });

  const result = send.data;

  return (
    <Card>
      <CardHeader className="border-b border-border py-4 px-5">
        <CardTitle className="card-title">Prompt playground</CardTitle>
      </CardHeader>
      <CardContent className="space-y-5 p-5">
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
            <FormField
              control={form.control}
              name="prompt"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Prompt</FormLabel>
                  <FormControl>
                    <Textarea
                      placeholder="Explain object storage in one sentence."
                      className="min-h-24"
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField
                control={form.control}
                name="max_tokens"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Max tokens</FormLabel>
                    <Select onValueChange={field.onChange} value={field.value}>
                      <FormControl>
                        <SelectTrigger className="w-32">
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
                    <FormDescription>Default from Settings.</FormDescription>
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="temperature"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Temperature</FormLabel>
                    <FormControl>
                      <RadioGroup
                        value={field.value}
                        onValueChange={field.onChange}
                        className="flex gap-6 pt-2"
                      >
                        {TEMPERATURE_OPTIONS.map((t) => (
                          <label key={t} className="flex items-center gap-2 text-sm cursor-pointer">
                            <RadioGroupItem value={t} />
                            {t}
                          </label>
                        ))}
                      </RadioGroup>
                    </FormControl>
                  </FormItem>
                )}
              />
            </div>
            <Button type="submit" disabled={!ready || send.isPending}>
              <Send className="h-3.5 w-3.5" aria-hidden="true" />
              {send.isPending ? "Generating..." : "Send"}
            </Button>
            {!ready && (
              <p className="text-sm text-muted-foreground">
                Available once the server is ready.
              </p>
            )}
          </form>
        </Form>

        {send.error && (
          <p role="alert" className="text-sm text-destructive">
            {send.error.message}
          </p>
        )}
        {result && (
          <div className="space-y-2 rounded-md border border-border p-4" aria-live="polite">
            <p className="whitespace-pre-wrap text-sm">{result.text || "(empty completion)"}</p>
            <p className="text-xs text-muted-foreground">
              Answered by <span className="font-mono">{result.model}@{shortRevision(result.revision)}</span>{" "}
              loaded from <span className="font-mono break-all">{result.loaded_root}</span>.{" "}
              {result.completion_tokens} tokens in {result.latency_ms} ms ({result.finish_reason}).
            </p>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
