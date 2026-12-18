/**
 * Modul Grafik Pendapatan 7 Hari Terakhir (Chart.js)
 */
(function () {
  let revenueChartInstance = null;

  function formatRupiahShort(val) {
    const n = Number(val) || 0;
    if (n >= 1000000) {
      return 'Rp ' + (n / 1000000).toFixed(1).replace('.', ',') + ' jt';
    }
    if (n >= 1000) {
      return 'Rp ' + Math.round(n / 1000) + ' rb';
    }
    return 'Rp ' + n;
  }

  function formatRupiahFull(val) {
    const n = Math.round(Number(val) || 0);
    return 'Rp ' + n.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  }

  function renderRevenueChart(canvasEl, labels, values) {
    if (!canvasEl || typeof window.Chart === 'undefined') return;

    const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
    const textColor = isDark ? '#A8B8C5' : '#5B6B78';
    const gridColor = isDark ? 'rgba(255, 255, 255, 0.07)' : 'rgba(20, 33, 43, 0.07)';
    const barColor = isDark ? '#4B94FF' : '#1E6FE8';
    const barTodayColor = isDark ? '#2AD0DC' : '#14B8C4';

    if (revenueChartInstance) {
      revenueChartInstance.destroy();
      revenueChartInstance = null;
    }

    const bgColors = values.map((_, idx) =>
      idx === values.length - 1 ? barTodayColor : barColor
    );

    revenueChartInstance = new window.Chart(canvasEl.getContext('2d'), {
      type: 'bar',
      data: {
        labels,
        datasets: [
          {
            label: 'Pendapatan Lunas',
            data: values,
            backgroundColor: bgColors,
            borderRadius: 8,
            borderSkipped: false,
            maxBarThickness: 38
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: isDark ? '#16242E' : '#14212B',
            titleColor: '#FFFFFF',
            bodyColor: '#FFFFFF',
            padding: 10,
            cornerRadius: 10,
            callbacks: {
              label(ctx) {
                return ' ' + formatRupiahFull(ctx.parsed.y);
              }
            }
          }
        },
        scales: {
          x: {
            grid: { display: false },
            ticks: {
              color: textColor,
              font: { family: "'Plus Jakarta Sans', system-ui", size: 12, weight: '600' }
            }
          },
          y: {
            beginAtZero: true,
            grid: { color: gridColor },
            border: { display: false },
            ticks: {
              color: textColor,
              font: { family: "'Plus Jakarta Sans', system-ui", size: 11 },
              callback(value) {
                return formatRupiahShort(value);
              }
            }
          }
        }
      }
    });
  }

  window.Charts = {
    renderRevenueChart
  };
})();
