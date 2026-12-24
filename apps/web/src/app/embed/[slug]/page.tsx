import { T } from "../../../i18n";
import { prisma } from "@/server/db";
import SharePage from "@/components/SharePage";

// Dashboard embed. Only shares the owner marked embeddable, without a
// password and not expired, render here. Everything else gets a plain
// message inside the frame. The frame-ancestors header for /embed is set
// in next.config.mjs; every other route keeps frame-ancestors 'self'.
export default async function Page({ params, searchParams }: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ section?: string }>;
}) {
  const { slug } = await params;
  const { section } = await searchParams;
  const share = await prisma.share.findUnique({ where: { slug } }).catch((err: unknown) => {
    console.error("embed share load failed", err);
    return null;
  });
  const live = share && share.embeddable && !share.passwordHash
    && (!share.expiresAt || share.expiresAt.getTime() > Date.now());
  if (!live) {
    return (
      <div className="card empty" style={{ margin: 24 }}>
         <T text="This dashboard is not available for embedding." />
</div>
    );
  }
  return <SharePage slug={slug} path={section ? [section] : []} embed />;
}
