"use client";
// Single-series bar chart of monthly collections (colour #4a8bf5 validated on the dark card surface #111d33). Hover shows values.
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

const fmt = (p: number) => "₹" + (p / 100).toLocaleString("en-IN");

export function CollectionChart({ data }: { data: { month: string; total: number }[] }) {
  return (
    <div className="h-56 w-full" role="img" aria-label={`Collections by month: ${data.map((d) => `${d.month} ${fmt(d.total)}`).join(", ")}`}>
      <ResponsiveContainer>
        <BarChart data={data} margin={{ top: 8, right: 4, left: 4, bottom: 0 }} barCategoryGap="28%">
          <CartesianGrid vertical={false} stroke="#213252" />
          <XAxis dataKey="month" tickLine={false} axisLine={false} tick={{ fill: "#a9b6cb", fontSize: 12 }} />
          <YAxis tickLine={false} axisLine={false} width={64} tick={{ fill: "#a9b6cb", fontSize: 12 }} tickFormatter={(v: number) => fmt(v)} />
          <Tooltip
            cursor={{ fill: "rgba(74,139,245,0.1)" }}
            contentStyle={{ background: "#1a2a49", border: "1px solid #2d4168", borderRadius: 8, color: "#f1f5fb", fontSize: 12 }}
            labelStyle={{ color: "#a9b6cb" }}
            formatter={(v) => [fmt(Number(v)), "Collected"]}
          />
          <Bar dataKey="total" fill="#4a8bf5" radius={[4, 4, 0, 0]} maxBarSize={40} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
