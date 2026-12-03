<script lang="ts">
  import { STATUS_META } from '#lib/config/health.js';
  import { eta, headway } from '#lib/format.js';
  import type { DirectionView, Headway, SegmentView } from '#lib/types.js';

  interface Props {
    direction: DirectionView;
    colour: string;
    selected: string | null;
    detailsId: string;
    onselect: (key: string) => void;
  }

  const { direction, colour, selected, detailsId, onselect }: Props = $props();

  const PX_PER_MIN = 32;
  const ROW_HEIGHT = 132;
  const TOP = 54;
  const SIDE = 28;
  const LABEL_GAP = 7;
  const MAX_CHAR_WIDTH = 6.2;
  const LABEL_SLACK = 28;

  /** Upper bound on how far left of its own station a name reaches, turned through 45 degrees. */
  const labelReach = (name: string) =>
    LABEL_GAP + (name.length * MAX_CHAR_WIDTH + LABEL_SLACK) * Math.SQRT1_2;

  const left = $derived(
    Math.max(SIDE, ...direction.stations.map((s) => labelReach(s.name) - s.x * PX_PER_MIN))
  );
  const width = $derived(left + direction.span * PX_PER_MIN + SIDE);
  const height = $derived(TOP + direction.rows * ROW_HEIGHT);
  const at = (x: number) => left + x * PX_PER_MIN;
  const lane = (row: number) => TOP + row * ROW_HEIGHT;

  const ticks = $derived(
    Array.from({ length: Math.floor(direction.span / 10) + 1 }, (_, i) => i * 10)
  );

  const STEPS: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1 };
  const nodes: SVGGElement[] = [];

  const stop = $derived(
    direction.segments.some((s) => s.key === selected) ? selected : direction.segments[0]?.key
  );

  const largest = ({ worst }: Headway) => (worst === null ? '' : `, largest gap ${headway(worst)}`);

  const describe = (segment: SegmentView) =>
    `${segment.fromName} to ${segment.toName}. ${STATUS_META[segment.headway.status].label}. ` +
    (segment.headway.observed === null
      ? 'No headway measured.'
      : `Trains every ${headway(segment.headway.observed)}, timetable ${headway(segment.headway.expected)}${largest(segment.headway)}.`);

  function activate(event: KeyboardEvent, index: number) {
    const step = STEPS[event.key];
    if (step) {
      event.preventDefault();
      nodes[index + step]?.focus();
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onselect(direction.segments[index].key);
    }
  }
</script>

<div class="frame">
  <svg
    viewBox="0 0 {width} {height}"
    style:width="{width}px"
    style:--line={colour}
    role="group"
    aria-label="Gap map, {direction.label}"
  >
    <g class="ruler" aria-hidden="true">
      {#each ticks as minute (minute)}
        <line x1={at(minute)} y1="30" x2={at(minute)} y2={height - 40} />
        <text x={at(minute)} y="20">{minute} min</text>
      {/each}
    </g>

    {#each direction.segments as segment, index (segment.key)}
      <g
        bind:this={nodes[index]}
        class="segment"
        class:selected={selected === segment.key}
        data-status={segment.headway.status}
        role="button"
        tabindex={stop === segment.key ? 0 : -1}
        aria-label={describe(segment)}
        aria-pressed={selected === segment.key}
        aria-controls={detailsId}
        onclick={() => onselect(segment.key)}
        onkeydown={(event) => activate(event, index)}
        onmouseenter={() => onselect(segment.key)}
        onfocus={() => onselect(segment.key)}
      >
        <line
          class="hit"
          x1={at(segment.x1)}
          y1={lane(segment.row1)}
          x2={at(segment.x2)}
          y2={lane(segment.row2)}
        />
        <line
          class="track"
          x1={at(segment.x1)}
          y1={lane(segment.row1)}
          x2={at(segment.x2)}
          y2={lane(segment.row2)}
        />
        {#if segment.headway.status === 'gap' || segment.headway.status === 'severe'}
          <line
            class="hatch"
            x1={at(segment.x1)}
            y1={lane(segment.row1)}
            x2={at(segment.x2)}
            y2={lane(segment.row2)}
          />
        {/if}
      </g>
    {/each}

    <g class="stations" aria-hidden="true">
      {#each direction.stations as station (station.id)}
        <line
          class:interchange={station.interchange.length > 0}
          x1={at(station.x)}
          y1={lane(station.row) - 9}
          x2={at(station.x)}
          y2={lane(station.row) + 9}
        />
        <text
          x={at(station.x) - LABEL_GAP}
          y={lane(station.row) + 16}
          transform="rotate(-45, {at(station.x) - LABEL_GAP}, {lane(station.row) + 16})"
        >
          {station.name}
        </text>
      {/each}
    </g>

    <g class="trains">
      {#each direction.trains as train (train.id)}
        <g
          class="train"
          style:--x="{at(train.x)}px"
          style:--y="{lane(train.row)}px"
          onmouseenter={() => train.segment && onselect(train.segment)}
          role="presentation"
        >
          <circle r="6.5" />
          <title>{train.towards} · {eta(train.eta)} to {train.nextName}</title>
        </g>
      {/each}
    </g>
  </svg>
</div>

<style>
  /* Edge shadows appear only on the side there is more map to scroll to. */
  .frame {
    overflow-x: auto;
    overscroll-behavior-x: contain;
    padding-block-end: var(--space-2);
    background:
      linear-gradient(to right, var(--surface) 40%, transparent) left / 48px 100% no-repeat local,
      linear-gradient(to left, var(--surface) 40%, transparent) right / 48px 100% no-repeat local,
      radial-gradient(farthest-side at 0 50%, rgb(0 0 0 / 0.18), transparent) left / 16px 100%
        no-repeat scroll,
      radial-gradient(farthest-side at 100% 50%, rgb(0 0 0 / 0.18), transparent) right / 16px 100%
        no-repeat scroll,
      var(--surface);
  }

  svg {
    display: block;
    height: auto;
  }

  .ruler,
  .stations {
    pointer-events: none;
  }

  .ruler {
    line {
      stroke: var(--rule);
      stroke-width: 1;
      stroke-dasharray: 2 6;
    }

    text {
      fill: var(--text-faint);
      font-size: 10px;
      font-variant-numeric: tabular-nums;
      text-anchor: middle;
    }
  }

  .segment {
    cursor: pointer;

    .hit {
      stroke: transparent;
      stroke-width: 22;
      stroke-linecap: round;
    }

    .track {
      stroke: var(--status);
      stroke-width: 7;
      stroke-linecap: round;
    }

    &[data-status='no-data'] .track {
      stroke-width: 3.5;
      opacity: 0.5;
    }

    .hatch {
      stroke: var(--surface);
      stroke-width: 7;
      stroke-linecap: butt;
      stroke-dasharray: 2 5;
    }

    &:hover .track,
    &.selected .track {
      stroke-width: 11;
    }

    &.selected .hit {
      stroke: var(--text);
      stroke-width: 17;
    }

    &:focus-visible {
      outline: none;
    }

    &:focus-visible .track {
      stroke-width: 11;
      stroke: var(--brand-bright);
    }
  }

  .stations {
    line {
      stroke: var(--text);
      stroke-width: 2;
      stroke-linecap: round;
      opacity: 0.55;
    }

    .interchange {
      stroke-width: 3.5;
      opacity: 1;
    }

    text {
      fill: var(--text-muted);
      font-size: 10.5px;
      text-anchor: end;
    }
  }

  .train {
    translate: var(--x) var(--y);
    transition: translate var(--swap) var(--ease);

    circle {
      fill: var(--line);
      stroke: var(--surface);
      stroke-width: 2.5;
    }
  }
</style>
