// Copyright (C) 2026 Yota Hamada
// SPDX-License-Identifier: GPL-3.0-or-later

import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  RestartPolicy,
  ServiceDAGRestartHold,
  ServiceDAGState,
  Status,
  StatusLabel,
  TriggerType,
} from '@/api/v1/schema';
import { Config, ConfigContext } from '@/contexts/ConfigContext';
import { UserPreferencesProvider } from '@/contexts/UserPreference';
import { I18nProvider } from '@/i18n/I18nProvider';
import type { ServiceDAG } from '@/features/service-dags/components/ServiceDAGState';
import DAGRunTable from '../DAGRunTable';

// The activity of the service DAGs, read once for all the rows: a day of
// buckets for svc.yaml.
const ACTIVITY = new Map([
  [
    'svc.yaml',
    {
      runs: [],
      truncated: false,
      resolutionSeconds: 1800,
      buckets: [
        {
          time: '2026-11-08T09:00:00Z',
          count: 21_000,
          failures: 0,
          minMs: 1,
          maxMs: 2,
          p50Ms: 1,
          p95Ms: 2,
        },
        {
          time: '2026-11-08T10:00:00Z',
          count: 1_000,
          failures: 100,
          minMs: 1,
          maxMs: 2,
          p50Ms: 1,
          p95Ms: 2,
        },
      ],
    },
  ],
]);

vi.mock('../StepDetailsTooltip', () => ({
  StepDetailsTooltip: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
}));

const config = {
  apiURL: '',
  basePath: '',
  tz: 'UTC',
  tzOffsetInSec: 0,
} as Config;

const NOW = Date.parse('2026-11-08T12:00:00Z');

function summary(id: string, name: string) {
  return {
    dagRunId: id,
    name,
    status: Status.Success,
    statusLabel: StatusLabel.succeeded,
    artifactsAvailable: false,
    autoRetryCount: 0,
    triggerType: TriggerType.scheduler,
    queuedAt: '2026-11-08T10:00:00Z',
    startedAt: '2026-11-08T10:00:01Z',
    finishedAt: '2026-11-08T10:00:02Z',
  };
}

const svc: ServiceDAG = {
  fileName: 'svc.yaml',
  name: 'svc',
  restartPolicy: RestartPolicy.always,
  restartWaitSec: 5,
  queue: 'svc',
  state: ServiceDAGState.running,
  suspended: false,
  consecutiveFailures: 0,
};

function LocationProbe() {
  const location = useLocation();
  return (
    <output data-testid="location">
      {location.pathname}
      {location.search}
    </output>
  );
}

function renderTable(
  props: Partial<React.ComponentProps<typeof DAGRunTable>> = {}
) {
  const table = (extra: Partial<React.ComponentProps<typeof DAGRunTable>>) => (
    <MemoryRouter>
      <LocationProbe />
      <ConfigContext.Provider value={config}>
        <UserPreferencesProvider>
          <I18nProvider>
            <DAGRunTable
              dagRuns={[summary('a1', 'alpha'), summary('b1', 'beta')]}
              serviceDags={[svc]}
              serviceActivity={ACTIVITY}
              onToggleBulkSelect={vi.fn()}
              {...props}
              {...extra}
            />
          </I18nProvider>
        </UserPreferencesProvider>
      </ConfigContext.Provider>
    </MemoryRouter>
  );
  const view = render(table({}));
  return {
    again: (extra: Partial<React.ComponentProps<typeof DAGRunTable>>) =>
      view.rerender(table(extra)),
  };
}

beforeEach(() => {
  // The chip of a running DAG animates its text unless the user prefers less
  // motion.
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    configurable: true,
    value: (query: string) => ({
      matches: false,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }),
  });
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.useRealTimers();
  Object.defineProperty(window, 'innerWidth', {
    writable: true,
    configurable: true,
    value: 1024,
  });
});

describe('the row of a service DAG in the list of runs', () => {
  it('stands before the runs', () => {
    renderTable();
    const rows = screen
      .getAllByRole('row')
      .slice(1)
      .map(
        (row) =>
          row.getAttribute('data-service-dag') ??
          within(row).queryByText(/alpha|beta/)?.textContent
      );
    expect(rows).toEqual(['svc', 'alpha', 'beta']);
  });

  // A new run changes the rows below. The row stays mounted.
  it('stays mounted while the runs change', () => {
    const { again } = renderTable();
    const row = screen.getByTestId('service-dag');
    again({ dagRuns: [summary('a2', 'alpha'), summary('b1', 'beta')] });
    expect(screen.getByTestId('service-dag')).toBe(row);
  });

  it('shows the marker, the compact count and the success rate', () => {
    renderTable();
    const row = within(screen.getByTestId('service-dag'));
    expect(row.getByText('svc')).toBeInTheDocument();
    expect(row.getByText('Service')).toBeInTheDocument();
    expect(row.getByTestId('compact-count')).toHaveTextContent('22k');
    expect(row.getByTestId('dag-service-availability')).toHaveTextContent(
      '99.54 %'
    );
  });

  it('shows the uptime of the window beside the count', () => {
    const svcActivity = ACTIVITY.get('svc.yaml')!;
    renderTable({
      serviceActivity: new Map([['svc.yaml', { ...svcActivity, uptime: 0.5 }]]),
    });
    const row = within(screen.getByTestId('service-dag'));
    expect(row.getByTestId('dag-service-uptime')).toHaveTextContent(
      'Uptime 50.00 %'
    );
  });

  // Until the activity of the DAG arrives, the strip keeps its room.
  it('shows a placeholder until the activity arrives', () => {
    renderTable({ serviceActivity: new Map() });
    const row = within(screen.getByTestId('service-dag'));
    expect(row.queryByTestId('dag-service-activity')).toBeNull();
    expect(row.getByTestId('dag-activity-pending')).toBeInTheDocument();
  });

  // A node that gives no activity, or an activity with no buckets, draws no
  // strip and no placeholder.
  it.each([
    ['a node without activity', undefined],
    [
      'an activity without buckets',
      new Map([['svc.yaml', { runs: [], truncated: false }]]),
    ],
  ])('draws no strip for %s', (_, serviceActivity) => {
    renderTable({ serviceActivity });
    const row = within(screen.getByTestId('service-dag'));
    expect(row.queryByTestId('dag-activity')).toBeNull();
    expect(row.queryByTestId('dag-activity-pending')).toBeNull();
    expect(row.getByText('svc')).toBeInTheDocument();
  });

  // The strip draws one cell for each slot of the window, 60 at the most.
  it('draws at most 60 cells whatever the count of runs', () => {
    renderTable();
    const strip = screen.getByTestId('dag-activity');
    expect(strip.children.length).toBeLessThanOrEqual(60);
    expect(strip).toHaveAttribute('data-runs', '22000');
  });

  // The chip and the text tell what the DAG does now.
  it.each([
    [ServiceDAGState.pending, 'Pending', 'Waiting for a run'],
    [ServiceDAGState.running, 'Healthy', 'Running'],
    [ServiceDAGState.restarting, 'Healthy', 'Next restart unknown'],
    [ServiceDAGState.failing, 'Failing', 'Next restart unknown'],
    [ServiceDAGState.suspended, 'Suspended', 'No new run'],
    [ServiceDAGState.stopped, 'Stopped', 'Stopped by an operator'],
  ])('shows the state %s and what it does', (state, label, text) => {
    renderTable({ serviceDags: [{ ...svc, state }] });
    const shown = within(screen.getByTestId('service-dag-state'));
    expect(screen.getByTestId('service-dag-state')).toHaveAttribute(
      'data-state',
      state
    );
    expect(shown.getByText(label)).toBeInTheDocument();
    expect(shown.getByText(text)).toBeInTheDocument();
  });

  // No run starts while the restarts are on hold: the row says so, and
  // gives no wait before a restart.
  it('says that the restarts are on hold', () => {
    renderTable({
      serviceDags: [
        {
          ...svc,
          state: ServiceDAGState.restarting,
          restartHold: ServiceDAGRestartHold.paused,
        },
      ],
    });
    const shown = within(screen.getByTestId('service-dag-state'));
    expect(
      shown.getByText('Restart on hold: the scheduler is paused')
    ).toBeInTheDocument();
    expect(shown.queryByText(/Wait/)).toBeNull();
  });

  it('shows no failure for a DAG that does not fail', () => {
    renderTable({
      serviceDags: [
        {
          ...svc,
          latestRun: { dagRunId: 'r', status: Status.Running },
        },
      ],
    });
    expect(screen.queryByTestId('service-dag-failure')).toBeNull();
  });

  // A count above zero while the DAG runs means that it keeps failing. The
  // live run is not a failure: the text opens no run.
  it('shows the failures in a row of a DAG that keeps failing', () => {
    renderTable({
      serviceDags: [
        {
          ...svc,
          consecutiveFailures: 2,
          latestRun: { dagRunId: 'r', status: Status.Running },
        },
      ],
    });
    const failure = screen.getByTestId('service-dag-failure');
    expect(failure).toHaveTextContent('2 failures in a row');
    expect(failure.closest('a')).toBeNull();
  });

  // The latest run that ended is the last failure: its text opens that run,
  // not the page of the DAG.
  it('opens the last failure from the row', () => {
    renderTable({
      serviceDags: [
        {
          ...svc,
          state: ServiceDAGState.failing,
          consecutiveFailures: 3,
          latestRun: {
            dagRunId: 'r',
            status: Status.Failed,
            finishedAt: '2026-11-08T11:00:00Z',
            error: 'step build: exit status 2',
          },
        },
      ],
    });
    const failure = screen.getByTestId('service-dag-failure');
    expect(failure).toHaveTextContent(
      '3 failures in a row: step build: exit status 2'
    );
    fireEvent.click(failure);
    expect(screen.getByTestId('location')).toHaveTextContent(
      /^\/dags\/svc\.yaml\?.*run=r$/
    );
  });

  it('shows 10+ at the cap of the failures in a row', () => {
    renderTable({
      serviceDags: [
        {
          ...svc,
          state: ServiceDAGState.failing,
          consecutiveFailures: 10,
          latestRun: {
            dagRunId: 'r',
            status: Status.Failed,
            finishedAt: '2026-11-08T11:00:00Z',
            error: 'boom',
          },
        },
      ],
    });
    expect(screen.getByTestId('service-dag-failure')).toHaveTextContent(
      '10+ failures in a row: boom'
    );
  });

  // A DAG whose state cannot be read shows why, in place of the error of
  // its latest run.
  it('shows the read error of a DAG that cannot be read', () => {
    renderTable({
      serviceDags: [
        {
          ...svc,
          state: ServiceDAGState.failing,
          consecutiveFailures: 2,
          readError: 'cannot read the status',
          latestRun: {
            dagRunId: 'r',
            status: Status.Failed,
            finishedAt: '2026-11-08T11:00:00Z',
            error: 'boom',
          },
        },
      ],
    });
    const failure = screen.getByTestId('service-dag-failure');
    expect(failure).toHaveTextContent('cannot read the status');
    expect(failure).not.toHaveTextContent('boom');
    expect(failure.closest('a')).toBeNull();
  });

  // The page of the DAG opens, as the row of the Workflows list opens it.
  // The name is a link, so the keyboard reaches it too.
  it('opens the page of the DAG on a click of the row', () => {
    renderTable();
    fireEvent.click(screen.getByTestId('service-dag'));
    expect(screen.getByTestId('location')).toHaveTextContent('/dags/svc.yaml');
    expect(screen.getByRole('link', { name: 'svc' })).toHaveAttribute(
      'href',
      expect.stringMatching(/^\/dags\/svc\.yaml/)
    );
  });

  // The keys of the list step through the runs: a service row is not a run.
  it('opens the first run, not the service DAG, on Enter', () => {
    renderTable();
    fireEvent.keyDown(window, { key: 'Enter' });
    expect(screen.getByTestId('location')).toHaveTextContent(
      /^\/dags\/alpha\?.*run=a1$/
    );
  });

  // A service DAG is a row of the list: the list is not empty when only
  // service DAGs remain, and the selection reaches the runs, not the row.
  // The arrow keys step through the runs: the scroll skips the service rows.
  it('scrolls to the run that the arrow keys reach', () => {
    const scrolled: Element[] = [];
    const original = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (this: Element) {
      scrolled.push(this);
    };
    try {
      renderTable();
      fireEvent.keyDown(window, { key: 'ArrowDown' });
      expect(scrolled).toHaveLength(1);
      expect(scrolled[0]).toHaveTextContent('beta');
    } finally {
      Element.prototype.scrollIntoView = original;
    }
  });

  // A service row is not a run: the selection and the batch actions reach
  // the runs only.
  it('gives a checkbox to the runs only', () => {
    renderTable();
    expect(screen.getAllByRole('checkbox')).toHaveLength(2);
    expect(
      within(screen.getByTestId('service-dag')).queryByRole('checkbox')
    ).toBeNull();
  });

  it('keeps the service rows above the empty state', () => {
    renderTable({ dagRuns: [] });
    expect(screen.getByText('No runs found')).toBeInTheDocument();
    expect(screen.getByTestId('service-dag')).toBeInTheDocument();
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0);
  });

  it('says that the runs load below the service rows', () => {
    renderTable({ dagRuns: [], isLoading: true });
    expect(screen.getByText('Loading runs...')).toBeInTheDocument();
    expect(screen.queryByText('No runs found')).toBeNull();
    expect(screen.getByTestId('service-dag')).toBeInTheDocument();
  });

  it('keeps the service rows above the load error of the runs', () => {
    renderTable({ dagRuns: [], loadError: <p>runs down</p> });
    expect(screen.getByText('runs down')).toBeInTheDocument();
    expect(screen.queryByText('No runs found')).toBeNull();
    expect(screen.getByTestId('service-dag')).toBeInTheDocument();
  });

  it('shows a card on a narrow screen', () => {
    Object.defineProperty(window, 'innerWidth', {
      writable: true,
      configurable: true,
      value: 400,
    });
    renderTable({
      serviceDags: [
        {
          ...svc,
          state: ServiceDAGState.failing,
          consecutiveFailures: 1,
          latestRun: {
            dagRunId: 'r',
            status: Status.Failed,
            finishedAt: '2026-11-08T11:00:00Z',
            error: 'boom',
          },
        },
      ],
    });
    const card = screen.getByTestId('service-dag');
    expect(card.tagName).toBe('DIV');
    expect(within(card).getByText('Service')).toBeInTheDocument();
    expect(within(card).getByText('Failing')).toBeInTheDocument();
    expect(within(card).getByText('Last run failed: boom')).toBeInTheDocument();
    fireEvent.click(card);
    expect(screen.getByTestId('location')).toHaveTextContent('/dags/svc.yaml');
  });
});
