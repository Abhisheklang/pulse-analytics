import { WebsiteSettingsView } from "@/components/AccountScreens";
import { ShieldsPanel } from "@/components/ShieldsPanel";
import { GtmInstallPanel, VerifyInstallPanel } from "@/components/InstallPanel";
export default async function Page({ params }: { params: Promise<{ websiteId: string }> }) {
  const { websiteId } = await params;
  return (
    <>
      <WebsiteSettingsView websiteId={websiteId} />
      <VerifyInstallPanel websiteId={websiteId} domain={null} />
      <GtmInstallPanel websiteId={websiteId} />
      <ShieldsPanel websiteId={websiteId} />
    </>
  );
}
