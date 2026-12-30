import type { DashboardData } from "@/server/dashboard/queries";
import { fmtInt, fmtMs } from "@/lib/format";
import { pretty, Tile, Ring, Bars } from "../parts";

export default function Agent({ d }: { d: DashboardData }) {
  return (
    <div className="grid grid-flow-row-dense gap-3 md:grid-cols-2 lg:grid-cols-12">
      <Tile title="Tools the agent called" hint="count · avg time" className="md:col-span-2 lg:col-span-7">
        <Bars rows={d.routes.map((r) => ({ label: r.route.replace(/_/g, " "), value: r.count, note: fmtMs(r.avgMs) }))} />
      </Tile>
      <Tile title="Guardrails fired" className="lg:col-span-5">
        <Bars rows={d.guardrails.map((g) => ({ label: pretty(g.name), value: g.count }))} empty="None fired in this range." />
      </Tile>
      <Tile title="Latency by stage" hint="average per call" className="md:col-span-2 lg:col-span-7">
        <Bars rows={[...d.byStage].sort((a, b) => b.avgLatencyMs - a.avgLatencyMs).map((s) => ({ label: s.stage, value: Math.round(s.avgLatencyMs), note: `${fmtInt(s.calls)} calls` }))} unit=" ms" />
      </Tile>
      <Tile title="Reliability" className="lg:col-span-5">
        <div className="space-y-4">
          <Ring value={Math.round((d.ops.refusedRate ?? 0) * 100)} max={d.ops.refusedRate === null ? null : 100} size={78}
            label="Declined, unverified" sub="answers the fact check could not verify, replaced by the support@alumnx.com reply" />
          <Ring value={d.kpis.groundingFailures} max={d.kpis.answers || null} size={78}
            label="Facts rewritten" sub={`${fmtInt(d.kpis.groundingFailures)} of ${fmtInt(d.kpis.answers)} answers failed the first fact check`} />
        </div>
      </Tile>
    </div>
  );
}
