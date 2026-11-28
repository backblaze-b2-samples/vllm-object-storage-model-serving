import Link from "next/link";
import { Server } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { LastPromptCard } from "@/components/dashboard/last-prompt-card";
import { StatsCards } from "@/components/dashboard/stats-cards";
import { RevisionsTable } from "@/components/revisions/revisions-table";

export default function DashboardPage() {
  return (
    <div className="space-y-8">
      <div className="animate-fade-in border-b border-border pb-5 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="page-title">Dashboard</h1>
          <p className="text-sm text-muted-foreground mt-1.5">
            Pinned model revisions on Backblaze B2 and the vLLM server streaming them.
          </p>
        </div>
        <Button asChild size="sm" className="h-8">
          <Link href="/serving">
            <Server className="h-3.5 w-3.5" />
            Open Serving
          </Link>
        </Button>
      </div>
      <StatsCards />
      <div className="grid gap-6 lg:grid-cols-[1fr_24rem]">
        <Card className="animate-fade-in-up stagger-3 min-w-0">
          <CardHeader className="border-b border-border py-4 px-5">
            <CardTitle className="card-title">Recent revisions</CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <RevisionsTable limit={5} />
          </CardContent>
        </Card>
        <div className="animate-fade-in-up stagger-4">
          <LastPromptCard />
        </div>
      </div>
    </div>
  );
}
