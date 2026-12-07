// Renders /api/analytics/summary/ as a definition list of key/value metrics.
const METRIC_INFO = {
  total_deals: { icon: "ti-businessplan"},
  deals_by_status: { icon: "ti-list-check"},
  deals_due_soon: { icon: "ti-clock"},
  open_quote_value: {icon: "ti-file-text"},
  receivables_outstanding: {icon: "ti-arrow-down-left", tone: "pos" },
  payables_outstanding: {icon: "ti-arrow-up-right", tone: "neg" },
};
async function loadAnalytics() {
  const status = document.getElementById("analytics-status");
  const metrics = document.getElementById("metrics");
  if (!metrics) return;

  try {
    const data = await API.get("/analytics/summary/");
    status.textContent = "Last refresh just now.";

    metrics.replaceChildren(
      ...Object.entries(data).map(([key, value]) => {
        const wrap = document.createElement("div");
        const dt = document.createElement("dt");
        const dd = document.createElement("dd");
        const info = METRIC_INFO[key] || { icon: "ti-chart-bar" };
        const icon = document.createElement("i");
        icon.className = "ti " + info.icon + " metric-icon";
        if (info.tone) icon.classList.add("tone-" + info.tone);
        const labelText = document.createElement("span");
        labelText.textContent = key.replace(/_/g, " ");
        dt.append(labelText, icon);
        if (typeof value === "number") {
          dd.textContent = value.toLocaleString();
        } else if (value && typeof value === "object") {
          dd.classList.add("breakdown");
          Object.entries(value).forEach(([k, v]) => {
            const row = document.createElement("div");
            const label = document.createElement("span");
            const count = document.createElement("span");
            label.textContent = k;
            count.textContent = v;
            row.append(label, count);
            dd.append(row);
          });
        } else {
          dd.textContent = String(value);
        }
        wrap.append(dt, dd);
        return wrap;
      })
    );
  } catch (error) {
    status.textContent = error.message;
  }
}

document.addEventListener("DOMContentLoaded", loadAnalytics);

async function loadStatusChart() {
  const canvas = document.getElementById("statusChart");
  if (!canvas) return;

  let labels = [];
  let counts = [];
  let values = [];
  let dealsByStatus = [];

  try {
    const data = await API.get("/analytics/deals-by-status/");
    const results = data.results || {};
    labels = Object.keys(results);
    dealsByStatus = labels.map((s) => results[s]);
    counts = dealsByStatus.map((deals) => deals.length);
    values = dealsByStatus.map((deals) => 
    deals.reduce((sum, d) => sum + d.value, 0)
  );
  } catch (error) {
    return;
  }
  let mode = "count";

  const chart = new Chart(canvas.getContext("2d"), {
    type: "bar",
    data: {
      labels: labels,
      datasets: [{
        data: counts,
        backgroundColor: "#3467b5",
        hoverBackgroundColor: "#28518f",
        borderRadius: 6,
        maxBarThickness: 64,
      }],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: "#1f3a66",
          padding: 12,
          bodySpacing: 5,
          callbacks: {
            title: (items) => {
              const i = items[0].dataIndex;
              if (mode === "count") {
                return labels[i] + " - " + counts[i] + " deal" + (counts[i] === 1 ? "" : "s");
              }
              return labels[i] + " - $" + values[i].toLocaleString();
            },
            label: () => "",
            afterBody: (items) => {
              const i = items[0].dataIndex;
              return dealsByStatus[i].map(
                (d) => "• " + d.deal + " ($" + d.value.toLocaleString() + ")"
              );
            },
          },
        },
      },
      scales: {
        y: { beginAtZero: true, ticks: { color: "#888" }, grid: { color: "rgba(0,0,0,0.06)" } },
        x: { ticks: { color: "#888" }, grid: {display: false} },
      },
    },
  });

  function setMode(m) {
    mode = m;
    chart.data.datasets[0].data = m === "count" ? counts : values;
    chart.options.scales.y.ticks.callback = 
    m === "value" ? (v) => "$" + v.toLocaleString() : (v) => v;
    chart.update();
    document.getElementById("btn-count").classList.toggle("active", m === "count");
    document.getElementById("btn-value").classList.toggle("active", m === "value");
  }
  document.getElementById("btn-count").addEventListener("click", () => setMode("count"));
  document.getElementById("btn-value").addEventListener("click", () => setMode("value"));
}

document.addEventListener("DOMContentLoaded", loadStatusChart);