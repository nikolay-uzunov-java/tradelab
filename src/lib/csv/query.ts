import { accountTypes } from '../accounts';
import { comparisonIds } from '../backtesting';
import { readDashboardQuery, type DashboardOptions } from '../analytics/dashboard-query';
import { readJournalQuery, type JournalParams } from '../journal-query';
import { movementNames } from '../ledger';

export const reports = {
  journal:'Trading Journal', ledger:'Account ledger', strategy:'Strategy performance',
  backtesting:'Backtesting results', calendar:'Calendar daily results',
};
export type Report = keyof typeof reports;
export function exportQuery(params: URLSearchParams, options: DashboardOptions) {
  const kind = params.get('report') as Report;
  const separator = params.get('separator') ?? ',';
  const native = kind==='journal' && params.get('mode')==='history';
  const keys = native
    ? 'mode account strategy version state q direction instrument session htf ltf from to result rrMin rrMax pnlMin pnlMax sort order'
    : kind==='ledger' ? 'account from to basis type'
    : kind==='backtesting' ? 'account from to'
    : 'account types period from to strategy version instrument session htf ltf direction settlement';
  const allowed = new Set(('report separator '+keys).split(' '));
  const values: JournalParams = Object.create(null);
  if (!Object.hasOwn(reports,kind) || (separator!==',' && separator!==';')) throw Error();
  for (const key of new Set(params.keys())) {
    const list = params.getAll(key);
    if (!allowed.has(key) || list.some(v => v.includes('\0'))) throw Error();
    if (key==='types' || (kind==='backtesting' && key==='account')) values[key]=list;
    else if (list.length===1) values[key]=list[0];
    else throw Error();
  }
  const args: {p_kind:string; p_accounts:string[]|null; p_types:readonly string[]|null; p_filters:Record<string,unknown>} =
    {p_kind: native?'history':kind,p_accounts:null,p_types:null,p_filters:{}};
  if (native) {
    const {filters,sort,order} = readJournalQuery(values);
    if (filters.account) args.p_accounts=[filters.account];
    else args.p_types=Object.keys(accountTypes);
    args.p_filters={...filters,sort,order};
  } else if (kind==='backtesting' || kind==='ledger') {
    const ids = comparisonIds(values);
    if (!ids.length || ids.length!==params.getAll('account').length || (kind==='ledger' && ids.length!==1)) throw Error();
    const {filters} = readJournalQuery({from:values.from,to:values.to});
    args.p_accounts=ids;
    args.p_filters={date_from:filters.from,date_to:filters.to};
    if (kind==='ledger') {
      const type = params.get('type'), basis = params.get('basis') ?? 'posted';
      if ((type && !Object.hasOwn(movementNames,type)) || !['posted','effective'].includes(basis)) throw Error();
      args.p_filters={...args.p_filters,basis,type:type||undefined};
    }
  } else {
    const query = readDashboardQuery(values,options);
    if (!values.account || !query.scope || ((values.from || values.to) && values.period!=='custom')) throw Error();
    if (kind==='calendar' && !query.period.date_from) throw Error();
    args.p_accounts=query.account?[query.account.id]:null;
    args.p_types=query.scope.accountTypes??null;
    args.p_filters=query.filters;
  }
  return {kind,args,separator:separator as ','|';'};
}
export type CsvQuery = ReturnType<typeof exportQuery>;
