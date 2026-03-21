import {
  Card,
  CardBody,
  PageSection,
  Pagination,
  PaginationVariant,
  Title,
  Toolbar,
  ToolbarContent,
  ToolbarItem,
} from '@patternfly/react-core';
import { Table, Tbody, Td, Th, Thead, Tr } from '@patternfly/react-table';
import type { OcpQuery } from 'api/queries/ocpQuery';
import { getQuery, parseQuery } from 'api/queries/ocpQuery';
import type { OcpReport } from 'api/reports/ocpReports';
import { ReportPathsType, ReportType } from 'api/reports/report';
import type { AxiosError } from 'axios';
import React from 'react';
import type { WrappedComponentProps } from 'react-intl';
import { injectIntl } from 'react-intl';
import { connect } from 'react-redux';
import { NoProviders } from 'routes/components/page/noProviders';
import { NotAvailable } from 'routes/components/page/notAvailable';
import { LoadingState } from 'routes/components/state/loadingState';
import { createMapStateToProps, FetchStatus } from 'store/common';
import { providersQuery, providersSelectors } from 'store/providers';
import { reportActions, reportSelectors } from 'store/reports';
import { formatCurrency } from 'utils/format';
import type { RouterComponentProps } from 'utils/router';
import { withRouter } from 'utils/router';
import { getCurrency } from 'utils/sessionStorage';
import {
  handleOnPerPageSelect,
  handleOnSetPage,
} from 'routes/utils/queryNavigate';
import messages from 'locales/messages';


import { styles } from './ocpPodCosts.styles';

interface OcpPodCostsStateProps {
  currency?: string;
  query: OcpQuery;
  report: OcpReport;
  reportError: AxiosError;
  reportFetchStatus: FetchStatus;
  reportQueryString: string;
  providersFetchStatus: FetchStatus;
}

interface OcpPodCostsDispatchProps {
  fetchReport: typeof reportActions.fetchReport;
  handleOnPerPageSelect: (query: OcpQuery, perPage: number) => void;
  handleOnSetPage: (query: OcpQuery, pageNumber: number) => void;
}

type OcpPodCostsOwnProps = RouterComponentProps & WrappedComponentProps;
type OcpPodCostsProps = OcpPodCostsStateProps & OcpPodCostsOwnProps & OcpPodCostsDispatchProps;

const reportType = ReportType.podCosts;
const reportPathsType = ReportPathsType.ocp;

const baseQuery: OcpQuery = {
  filter: {
    limit: 10,
    offset: 0,
    resolution: 'monthly',
    time_scope_units: 'month',
    time_scope_value: -1,
  },
  group_by: {
    pod: '*',
  },
  order_by: {
    cost_total: 'desc',
  },
};

// Extract flat items from the nested report data structure
const extractReportItems = (report: OcpReport): any[] => {
  const items: any[] = [];
  if (!report?.data) {
    return items;
  }
  for (const dateEntry of report.data) {
    // Look for pods or projects or clusters
    const dataKeys = ['pods', 'projects', 'clusters', 'nodes'];
    for (const dataKey of dataKeys) {
      const groups = (dateEntry as any)[dataKey];
      if (Array.isArray(groups)) {
        for (const group of groups) {
          const groupNameKey = dataKey.slice(0, -1); // 'pods' -> 'pod'
          const groupName = group[groupNameKey];
          if (group.values && Array.isArray(group.values)) {
            for (const val of group.values) {
              items.push({
                ...val,
                [groupNameKey]: groupName,
                // Handle mixed structures
                namespace: group.project || group.namespace,
                cluster: group.cluster,
                clusters: group.clusters,
              });
            }
          }
        }
      }
    }
    // Fallback if no grouping
    if (items.length === 0 && (dateEntry as any).values) {
      for (const val of (dateEntry as any).values) {
        items.push(val);
      }
    }
  }
  return items;
};

class OcpPodCosts extends React.Component<OcpPodCostsProps> {
  public componentDidMount() {
    this.updateReport();
  }

  public componentDidUpdate(prevProps: OcpPodCostsProps) {
    const { report, reportError, reportQueryString } = this.props;
    if (prevProps.reportQueryString !== reportQueryString || (!report && !reportError)) {
      this.updateReport();
    }
  }

  private updateReport = () => {
    const { fetchReport, reportQueryString } = this.props;
    fetchReport(reportPathsType, reportType, reportQueryString);
  };

  private getPagination = (isBottom: boolean) => {
    const { query, report, handleOnPerPageSelect, handleOnSetPage } = this.props;

    const count = report?.meta?.count || 0;
    const limit = report?.meta?.filter?.limit || 0;
    const offset = report?.meta?.filter?.offset || 0;
    const page = Math.trunc(offset / limit) + 1;

    return (
      <Pagination
        isCompact={!isBottom}
        itemCount={count}
        onPerPageSelect={(event, perPage) => handleOnPerPageSelect(query, perPage)}
        onSetPage={(event, pageNumber) => handleOnSetPage(query, pageNumber)}
        page={page}
        perPage={limit}
        variant={isBottom ? PaginationVariant.bottom : PaginationVariant.top}
        widgetId={`pagination${isBottom ? '-bottom' : ''}`}
      />
    );
  };

  private formatValue = (val: any): string => {
    if (val === undefined || val === null) {
      return '-';
    }
    // Packed value: { value: number, units: string }
    if (typeof val === 'object' && val.value !== undefined) {
      return Number(val.value).toFixed(2);
    }
    // Raw number
    if (typeof val === 'number' || typeof val === 'string') {
      return Number(val).toFixed(2);
    }
    return '-';
  };

  private formatCost = (item: any): string => {
    // cost is packed as { raw: {...}, markup: {...}, total: { value, units }, ... }
    const cost = item.cost;
    if (cost?.total?.value !== undefined) {
      return formatCurrency(cost.total.value, cost.total.units || 'USD');
    }
    // Fallback: flat cost_total
    if (item.cost_total !== undefined) {
      const val = typeof item.cost_total === 'object' ? item.cost_total.value : item.cost_total;
      return formatCurrency(val, 'USD');
    }
    return '-';
  };

  public render() {
    const { intl, report, reportError, reportFetchStatus } = this.props;
    const title = intl.formatMessage(messages.ocpPodCostsTitle);

    if (reportError) {
      return <NotAvailable title={title} />;
    }
    if (reportFetchStatus === FetchStatus.inProgress && !report) {
      return <Loading title={title} />;
    }

    const reportItems = extractReportItems(report);
    const isLoading = reportFetchStatus === FetchStatus.inProgress;

    return (
      <>
        <PageSection style={styles.headerContainer}>
          <Title headingLevel="h1" size="2xl" style={{ color: 'var(--pf-v5-global--Color--light-100)' }}>
            {title}
          </Title>
        </PageSection>
        <PageSection>
          <Card>
            <CardBody>
              <Toolbar>
                <ToolbarContent>
                  <ToolbarItem>{this.getPagination()}</ToolbarItem>
                </ToolbarContent>
              </Toolbar>
              {isLoading ? (
                <LoadingState />
              ) : (
                <>
                  <Table aria-label="Pod Costs Table" variant="compact">
                    <Thead>
                      <Tr>
                        <Th>{intl.formatMessage(messages.ocpPodCostsPod)}</Th>
                        <Th>{intl.formatMessage(messages.ocpPodCostsProject)}</Th>
                        <Th>{intl.formatMessage(messages.ocpPodCostsCluster)}</Th>
                        <Th>{intl.formatMessage(messages.ocpPodCostsCpuUsage)}</Th>
                        <Th>{intl.formatMessage(messages.ocpPodCostsMemoryUsage)}</Th>
                        <Th>{intl.formatMessage(messages.ocpPodCostsCost)}</Th>
                      </Tr>
                    </Thead>
                    <Tbody>
                      {reportItems.length > 0 ? (
                        reportItems.map((item, index) => (
                          <Tr key={index}>
                            <Td>{item.pod || '-'}</Td>
                            <Td>{item.project || item.namespace || '-'}</Td>
                            <Td>{item.clusters?.join(', ') || item.cluster || '-'}</Td>
                            <Td>{this.formatValue(item.usage_cpu ?? item.usage)}</Td>
                            <Td>{this.formatValue(item.usage_memory ?? item.request)}</Td>
                            <Td>{this.formatCost(item)}</Td>
                          </Tr>
                        ))
                      ) : (
                        <Tr>
                          <Td colSpan={6}>
                            <div style={{ textAlign: 'center', padding: '2rem' }}>
                              {intl.formatMessage(messages.ocpPodCostsNoData)}
                            </div>
                          </Td>
                        </Tr>
                      )}
                    </Tbody>
                  </Table>
                  <div style={styles.paginationContainer}>{this.getPagination(true)}</div>
                </>
              )}
            </CardBody>
          </Card>
        </PageSection>
      </>
    );
  }
}

const mapStateToProps = createMapStateToProps<OcpPodCostsOwnProps, OcpPodCostsStateProps>((state, { router }) => {
  const queryFromRoute = parseQuery<OcpQuery>(router.location.search);
  const currency = getCurrency();

  const query: any = { ...baseQuery, ...queryFromRoute };

  const reportQuery = {
    currency,
    filter: { ...query.filter, resolution: 'monthly', time_scope_units: 'month' },
    group_by: query.group_by,
    order_by: query.order_by,
  };

  const reportQueryString = getQuery(reportQuery);
  const report = reportSelectors.selectReport(state, reportPathsType, reportType, reportQueryString);
  const reportError = reportSelectors.selectReportError(state, reportPathsType, reportType, reportQueryString);
  const reportFetchStatus = reportSelectors.selectReportFetchStatus(state, reportPathsType, reportType, reportQueryString);

  const providersFetchStatus = providersSelectors.selectProvidersFetchStatus(state, providersQuery);
  return { currency, query, report, reportError, reportFetchStatus, reportQueryString, providersFetchStatus };
});

const mapDispatchToProps: OcpPodCostsDispatchProps = {
  fetchReport: reportActions.fetchReport,
  handleOnPerPageSelect,
  handleOnSetPage,
};

export default injectIntl(withRouter(connect(mapStateToProps, mapDispatchToProps)(OcpPodCosts)));
