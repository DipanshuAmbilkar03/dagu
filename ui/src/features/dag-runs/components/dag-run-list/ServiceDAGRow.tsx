// Copyright (C) 2026 Yota Hamada
// SPDX-License-Identifier: GPL-3.0-or-later

import { ServiceDAGState, type components } from '@/api/v1/schema';
import { Badge } from '@/components/ui/badge';
import StatusChip from '@/components/ui/status-chip';
import { TableCell, TableRow } from '@/components/ui/table';
import ActivityBars from '@/features/dags/components/dag-list/ActivityBars';
import ServiceActivityStrip from '@/features/dags/components/dag-list/ServiceActivityStrip';
import { PeekLink } from '@/features/peek/PeekLink';
import { usePeekOrOpen } from '@/features/peek/usePeekOrOpen';
import { useI18n } from '@/i18n/I18nProvider';
import {
  SERVICE_STATE_CHIP,
  type ServiceDAG,
} from '@/features/service-dags/components/ServiceDAGState';

type Activity = components['schemas']['DAGListActivity'];

/** The server counts at most this many failures in a row. */
const STREAK_LIMIT = 10;

interface Props {
  dag: ServiceDAG;
  /**
   * The activity of the service DAGs by file name, read once for all rows.
   * Undefined on a node that gives no activity.
   */
  activity?: ReadonlyMap<string, Activity>;
}

/**
 * The strip of the run history of the last 24 hours, as in the Workflows
 * list: a placeholder until the activity of the DAG arrives, and nothing on
 * a node that gives no activity or for an activity with no buckets.
 */
function Strip({ dag, activity }: Props) {
  if (!activity) return null;
  const read = activity.get(dag.fileName);
  if (!read) return <ActivityBars activity={undefined} fluid />;
  return read.buckets ? (
    <ServiceActivityStrip activity={read} fileName={dag.fileName} fluid />
  ) : null;
}

function Title({ dag }: Pick<Props, 'dag'>) {
  const { ts } = useI18n();
  return (
    <div className="flex min-w-0 items-center gap-1">
      <PeekLink
        peek={{ dag: dag.fileName }}
        className="min-w-0 truncate hover:underline"
        onClick={(event) => event.stopPropagation()}
      >
        {dag.name}
      </PeekLink>
      <Badge
        variant="outline"
        className="h-[18px] shrink-0 rounded px-1.5 py-0 text-[11px] font-normal text-muted-foreground"
      >
        {ts('Service')}
      </Badge>
    </div>
  );
}

/** The state of the DAG, with the wait before a restart. */
function State({ dag }: Pick<Props, 'dag'>) {
  const { ts } = useI18n();
  const [status, label] = SERVICE_STATE_CHIP[dag.state];
  return (
    <span
      data-testid="service-dag-state"
      data-state={dag.state}
      className="flex flex-wrap items-center gap-x-2 gap-y-0.5"
    >
      <StatusChip status={status} size="xs">
        {label}
      </StatusChip>
      {dag.restartWaitSec > 0 && (
        <span className="whitespace-nowrap text-muted-foreground">
          {ts('Wait {seconds} s', { seconds: dag.restartWaitSec })}
        </span>
      )}
    </span>
  );
}

/**
 * Why a failing DAG fails: the failures in a row, and the error of the
 * latest run or the reason why its state is unknown.
 */
function Failure({ dag }: Pick<Props, 'dag'>) {
  const { ts } = useI18n();
  if (dag.state !== ServiceDAGState.failing) return null;
  const error = dag.readError ?? dag.latestRun?.error;
  const streak = dag.consecutiveFailures;
  return (
    <span data-testid="service-dag-failure" className="flex flex-col">
      {streak > 0 && (
        <span className="whitespace-nowrap text-error">
          {ts('{count} failed in a row', {
            count: streak >= STREAK_LIMIT ? `${STREAK_LIMIT}+` : streak,
          })}
        </span>
      )}
      {error && (
        <span
          title={error}
          className="line-clamp-2 whitespace-normal break-words text-muted-foreground"
        >
          {error}
        </span>
      )}
    </span>
  );
}

/**
 * The row of the table for one service DAG: the name with its marker, the
 * strip of its run history, its state with the wait before a restart, and,
 * while it fails, the failures in a row and the error. The detail of the
 * strip gives the time of the last failure. A click opens the page of the
 * DAG. `bulk` tells whether the table has the select column, and
 * `optionalColumns` how many optional columns stand before Queued At.
 */
export function ServiceDAGRow({
  dag,
  activity,
  bulk,
  optionalColumns,
}: Props & { bulk: boolean; optionalColumns: number }) {
  const peekOrOpen = usePeekOrOpen();
  // The table: [select] Name, Run ID, Status, Trigger, [Profile],
  // [Scheduled At], Queued At, Started At, Duration, Worker. The strip spans
  // the columns of the run ID to the optional ones; the state, the two dates;
  // the failure, the other two.
  return (
    <TableRow
      data-testid="service-dag"
      data-service-dag={dag.name}
      className="cursor-pointer border-l-4 border-l-transparent bg-muted/30 hover:bg-muted/50"
      style={{ fontSize: '0.8125rem' }}
      onClick={(event) => peekOrOpen({ dag: dag.fileName }, event)}
    >
      {bulk && <TableCell className="px-0 py-1" />}
      <TableCell className="px-2 py-1 font-normal">
        <Title dag={dag} />
      </TableCell>
      <TableCell colSpan={3 + optionalColumns} className="px-2 py-1">
        <Strip dag={dag} activity={activity} />
      </TableCell>
      <TableCell colSpan={2} className="px-2 py-1">
        <State dag={dag} />
      </TableCell>
      <TableCell colSpan={2} className="px-2 py-1">
        <Failure dag={dag} />
      </TableCell>
    </TableRow>
  );
}

/** The card of the same row, for a narrow screen. */
export function ServiceDAGCard({ dag, activity }: Props) {
  const peekOrOpen = usePeekOrOpen();
  return (
    <div
      data-testid="service-dag"
      data-service-dag={dag.name}
      className="flex cursor-pointer flex-col gap-2 rounded-lg border border-l-4 border-border bg-muted/30 p-3"
      onClick={(event) => peekOrOpen({ dag: dag.fileName }, event)}
    >
      <Title dag={dag} />
      <Strip dag={dag} activity={activity} />
      <State dag={dag} />
      <Failure dag={dag} />
    </div>
  );
}
