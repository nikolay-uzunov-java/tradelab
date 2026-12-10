import { TemplateEditor } from '../../editor';

export default async function EditTemplate({ params }: { params: Promise<{ id: string }> }) {
  return <TemplateEditor id={(await params).id} />;
}