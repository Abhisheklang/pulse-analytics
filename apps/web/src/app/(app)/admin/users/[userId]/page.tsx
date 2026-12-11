import { AdminUserDetailView } from "@/components/AdminScreens";
export default async function Page({ params }: { params: Promise<{ userId: string }> }) {
  const { userId } = await params;
  return <AdminUserDetailView userId={userId} />;
}
