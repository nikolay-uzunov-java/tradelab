import { dashboardHref, type DashboardQuery } from '@/lib/analytics/dashboard-query';
import { CsvDownload } from './csv-download';

export function CsvScope({query,report}: {query:DashboardQuery;report:'journal'|'calendar'|'strategy'}) {
  const params = new URLSearchParams(dashboardHref(query,{journal:true}).split('?')[1]);
  params.delete('overview');
  const scope = query.account?.name ?? query.values.types.join(' + ');
  const dates = query.values.from ? query.values.from + ' – ' + query.values.to + ' UTC' : 'All time';
  const label = {journal:'All matching positions',strategy:'All matching historical versions, before subgroup filters',calendar:'Every day of this month'};
  return <CsvDownload key={params.toString()} report={report} params={params.toString()}
    description={[label[report],scope,dates,'Applied journal filters'].join(' · ')} />;
}
