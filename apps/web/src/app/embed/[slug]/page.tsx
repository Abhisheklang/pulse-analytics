import { prisma } from "@/server/db";
import SharePage from "@/components/SharePage";

// Dashboard embed. Only shares the owner marked embeddable, without a
// password and not expired, render here. Everything else gets a plain
// message inside the frame. The frame-ancestors header for /embed is set
// in next.config.mjs; every other route keeps frame-ancestors 'self'.
export default async function Page({ params }: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const share = await prisma.share.findUnique({ where: { slug } }).catch(() => null);
  const live = share && share.embeddable && !share.passwordHash
    && (!share.expiresAt || share.expiresAt.getTime() > Date.now());
  if (!live) {
    return (
      <div className="card empty" style={{ margin: 24 }}>
        This dashboard is not available for embedding.
      </div>
    );
  }
  return <SharePage slug={slug} path={[]} embed />;
}
