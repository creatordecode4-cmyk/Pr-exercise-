// One exercise. Static export: a page per catalog entry, built at build time.
import { CATALOG } from '@pr/core';
import { ExerciseScreen } from '../../../components/workout/ExerciseScreen';

export const dynamicParams = false;
export const generateStaticParams = () => CATALOG.map((e) => ({ id: e.id }));

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ExerciseScreen id={id} />;
}
