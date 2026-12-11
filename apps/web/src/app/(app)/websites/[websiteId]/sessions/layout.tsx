export default function SessionsLayout({ children, modal }: {
  children: React.ReactNode; modal: React.ReactNode;
}) {
  return <>{children}{modal}</>;
}
