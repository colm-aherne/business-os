"use client";

import { useState } from "react";
import { ScanSearch } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmailResearcher } from "@/components/research/email-researcher";

/** "Personalised email" on a contact: reads their website and writes the cold email, closed until asked for. */
export function ResearchCard({ contactId, website, firstName }: { contactId: string; website: string | null; firstName: string | null }) {
  const [open, setOpen] = useState(false);
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <div>
          <CardTitle className="flex items-center gap-2 text-base">
            <ScanSearch className="size-4 text-muted-foreground" aria-hidden />
            Personalised email
          </CardTitle>
          {!open && <p className="mt-1 text-xs text-muted-foreground">Reads their website and writes a cold email from what it finds. Nothing is sent.</p>}
        </div>
        <Button type="button" size="sm" variant={open ? "ghost" : "outline"} onClick={() => setOpen((o) => !o)}>
          {open ? "Close" : "Research & write"}
        </Button>
      </CardHeader>
      {open && (
        <CardContent>
          <EmailResearcher contactId={contactId} defaultUrl={website ?? ""} defaultName={firstName ?? ""} compact />
        </CardContent>
      )}
    </Card>
  );
}
