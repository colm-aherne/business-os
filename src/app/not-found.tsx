import Link from "next/link";
import { BrandMark } from "@/components/brand-mark";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <main className="flex min-h-svh flex-col items-center justify-center gap-6 px-4 text-center">
      <BrandMark />
      <div>
        <h1 className="text-xl font-semibold">Page not found</h1>
        <p className="mt-1.5 text-sm text-muted-foreground">That page doesn&apos;t exist or has moved.</p>
      </div>
      <Button asChild variant="outline">
        <Link href="/">Back to Overview</Link>
      </Button>
    </main>
  );
}
