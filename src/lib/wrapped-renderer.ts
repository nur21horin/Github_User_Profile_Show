import type { WrappedData } from "@/lib/github-wrapped";

export const WRAPPED_SCENE_SECONDS = 3.25;
export const WRAPPED_SCENES = ["Intro", "Coding Journey", "Contribution Heatmap", "Consistency", "Languages", "Repository Journey", "Activity", "Your Year in Code"] as const;
export const WRAPPED_DURATION = WRAPPED_SCENE_SECONDS * WRAPPED_SCENES.length;

export type WrappedSize = { width: number; height: number; label: string };
export const WRAPPED_SIZES: WrappedSize[] = [
  { width: 1920, height: 1080, label: "16:9 · 1920×1080" },
  { width: 1080, height: 1920, label: "9:16 · 1080×1920" },
  { width: 1080, height: 1080, label: "1:1 · 1080×1080" },
];

const COLORS = ["#38bdf8", "#34d399", "#a78bfa", "#fb7185", "#fbbf24", "#2dd4bf", "#818cf8", "#a3e635"];
const clamp = (value: number, min = 0, max = 1) => Math.max(min, Math.min(max, value));
const format = (value: number) => new Intl.NumberFormat().format(value);

function rounded(ctx: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, radius: number, fill: string) {
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.roundRect(x, y, width, height, radius);
  ctx.fill();
}

function text(ctx: CanvasRenderingContext2D, value: string, x: number, y: number, size: number, color: string, weight = 600, align: CanvasTextAlign = "center") {
  ctx.font = `${weight} ${size}px ui-sans-serif, system-ui, -apple-system, Segoe UI, sans-serif`;
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = "middle";
  ctx.fillText(value, x, y, ctx.canvas.width * 0.86);
}

function drawAvatar(ctx: CanvasRenderingContext2D, image: CanvasImageSource | null, x: number, y: number, diameter: number) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(x, y, diameter / 2, 0, Math.PI * 2);
  ctx.clip();
  if (image) ctx.drawImage(image, x - diameter / 2, y - diameter / 2, diameter, diameter);
  else {
    const gradient = ctx.createLinearGradient(x - diameter / 2, y - diameter / 2, x + diameter / 2, y + diameter / 2);
    gradient.addColorStop(0, "#34d399"); gradient.addColorStop(1, "#38bdf8");
    ctx.fillStyle = gradient; ctx.fillRect(x - diameter / 2, y - diameter / 2, diameter, diameter);
    text(ctx, "@", x, y + diameter * 0.02, diameter * 0.52, "#06251f", 700);
  }
  ctx.restore();
  ctx.strokeStyle = "rgba(255,255,255,.72)"; ctx.lineWidth = Math.max(2, diameter * 0.025);
  ctx.beginPath(); ctx.arc(x, y, diameter / 2, 0, Math.PI * 2); ctx.stroke();
}

function numberCard(ctx: CanvasRenderingContext2D, x: number, y: number, width: number, title: string, value: string, accent: string) {
  const h = ctx.canvas.height * 0.2;
  rounded(ctx, x, y, width, h, Math.min(24, h * 0.15), "rgba(255,255,255,.075)");
  rounded(ctx, x, y, Math.max(6, width * 0.012), h, 8, accent);
  text(ctx, title.toUpperCase(), x + width * 0.08, y + h * 0.26, ctx.canvas.height * 0.022, "#aebfcd", 600, "left");
  text(ctx, value, x + width * 0.08, y + h * 0.63, ctx.canvas.height * 0.058, "#f8fafc", 750, "left");
}

function drawSceneContent(ctx: CanvasRenderingContext2D, data: WrappedData, scene: number, avatar: CanvasImageSource | null, entry: number) {
  const width = ctx.canvas.width;
  const height = ctx.canvas.height;
  const portrait = height > width * 1.2;
  const cx = width / 2;
  const pad = width * (portrait ? 0.09 : 0.075);
  ctx.globalAlpha = entry;
  ctx.save();
  ctx.translate(0, (1 - entry) * height * 0.035);

  if (scene === 0 || scene === 7) {
    const intro = scene === 0;
    drawAvatar(ctx, avatar, cx, height * (portrait ? 0.34 : 0.36), Math.min(width, height) * (portrait ? 0.28 : 0.24));
    text(ctx, intro ? "YOUR YEAR IN CODE" : "THAT WAS YOUR YEAR", cx, height * 0.61, height * 0.04, "#a7f3d0", 700);
    text(ctx, `@${data.username}`, cx, height * 0.7, height * 0.085, "#ffffff", 800);
    text(ctx, String(data.year), cx, height * 0.8, height * 0.055, "#c4b5fd", 700);
    if (!intro) text(ctx, `${data.activityAvailable ? `${format(data.commitsFound)} observed commits` : "commit data unavailable"} · ${format(data.publicRepositoryCount)} public repos`, cx, height * 0.89, height * 0.023, "#d7e2eb", 500);
  } else if (scene === 1) {
    text(ctx, "CODING JOURNEY", cx, height * 0.12, height * 0.036, "#a7f3d0", 700);
    text(ctx, data.activityAvailable ? format(data.commitsFound) : "Unavailable", cx, height * 0.34, height * 0.15, "#ffffff", 800);
    text(ctx, data.activityAvailable ? "observed authored commits" : "public commit data was not returned", cx, height * 0.46, height * 0.035, "#cbd5e1", 500);
    text(ctx, `Across ${data.repositoriesScanned} scanned public repositories`, cx, height * 0.54, height * 0.025, "#93a4b7", 500);
    const chartX = pad * 1.15; const chartY = height * 0.68; const chartW = width - chartX * 2; const chartH = height * 0.17;
    const max = Math.max(1, ...data.monthlyCommits);
    const activeMonthIndex = data.mostActiveMonth ? ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"].indexOf(data.mostActiveMonth.label) : -1;
    if (data.activityAvailable) data.monthlyCommits.forEach((count, index) => {
      const gap = chartW * 0.014; const barW = (chartW - gap * 11) / 12; const barH = Math.max(height * 0.008, (count / max) * chartH);
      rounded(ctx, chartX + index * (barW + gap), chartY + chartH - barH, barW, barH, Math.min(10, barW / 3), index === activeMonthIndex && count ? "#34d399" : "#38bdf8");
    });
    text(ctx, "JAN", chartX, chartY + chartH + height * 0.04, height * 0.018, "#94a3b8", 500, "left");
    text(ctx, "DEC", chartX + chartW, chartY + chartH + height * 0.04, height * 0.018, "#94a3b8", 500, "right");
  } else if (scene === 2) {
    text(ctx, "CONTRIBUTION HEATMAP", cx, height * 0.12, height * 0.036, "#a7f3d0", 700);
    text(ctx, "A year of observed commits", cx, height * 0.21, height * 0.05, "#ffffff", 700);
    const janDay = new Date(Date.UTC(data.year, 0, 1)).getUTCDay();
    const cell = Math.min(height * (portrait ? 0.018 : 0.036), (width - pad * 2) / 56);
    const gap = Math.max(3, cell * 0.23);
    const gridW = 53 * (cell + gap) - gap;
    const startX = cx - gridW / 2;
    const startY = height * (portrait ? 0.38 : 0.39);
    const max = Math.max(1, ...data.days.map((day) => day.count));
    if (data.activityAvailable) data.days.forEach((day, index) => {
      const date = new Date(`${day.date}T00:00:00Z`);
      const col = Math.floor((index + janDay) / 7); const row = date.getUTCDay();
      const level = day.count ? Math.max(0.22, Math.sqrt(day.count / max)) : 0;
      ctx.fillStyle = day.count ? `rgba(52,211,153,${0.22 + level * 0.78})` : "rgba(255,255,255,.07)";
      ctx.beginPath(); ctx.roundRect(startX + col * (cell + gap), startY + row * (cell + gap), cell, cell, Math.max(2, cell * 0.2)); ctx.fill();
    });
    text(ctx, data.activityAvailable ? `${format(data.commitsFound)} observed commits · ${[...new Set(data.days.filter((day) => day.count).map((day) => day.date))].length} observed active days` : "Public commit activity unavailable", cx, height * 0.68, height * 0.032, "#dbeafe", 600);
    text(ctx, data.activityAvailable ? "Empty squares may include activity outside the scanned public repositories." : "No contribution or commit count has been inferred.", cx, height * 0.77, height * 0.022, "#9aabba", 400);
  } else if (scene === 3) {
    text(ctx, "CONSISTENCY", cx, height * 0.13, height * 0.036, "#a7f3d0", 700);
    text(ctx, !data.activityAvailable ? "Unavailable" : data.longestObservedStreak ? `${data.longestObservedStreak} days` : "No streak found", cx, height * 0.43, height * 0.12, "#ffffff", 800);
    text(ctx, "longest observed commit streak", cx, height * 0.56, height * 0.035, "#cbd5e1", 500);
    text(ctx, "Calculated from dates returned by the scanned public repositories.", cx, height * 0.68, height * 0.022, "#9aabba", 400);
  } else if (scene === 4) {
    text(ctx, "LANGUAGES", cx, height * 0.12, height * 0.036, "#a7f3d0", 700);
    text(ctx, `Top ${Math.min(3, data.languages.length)} by source bytes`, cx, height * 0.22, height * 0.05, "#ffffff", 700);
    const topLanguages = data.languages.slice(0, 3);
    if (!topLanguages.length) text(ctx, "Language data unavailable", cx, height * 0.5, height * 0.04, "#cbd5e1", 600);
    topLanguages.forEach((language, index) => {
      const y = height * 0.38 + index * height * 0.16;
      text(ctx, `${index + 1}. ${language.name}`, pad, y, height * 0.038, "#f8fafc", 700, "left");
      text(ctx, `${language.percentage.toFixed(1)}%`, width - pad, y, height * 0.034, "#cbd5e1", 600, "right");
      rounded(ctx, pad, y + height * 0.04, width - pad * 2, height * 0.018, 10, "rgba(255,255,255,.1)");
      rounded(ctx, pad, y + height * 0.04, (width - pad * 2) * language.percentage / 100, height * 0.018, 10, COLORS[index]);
    });
    text(ctx, `Language bytes from ${data.languageRepositoriesScanned} scanned repositories`, cx, height * 0.88, height * 0.021, "#9aabba", 400);
  } else if (scene === 5) {
    text(ctx, "REPOSITORY JOURNEY", cx, height * 0.12, height * 0.036, "#a7f3d0", 700);
    text(ctx, `${format(data.publicRepositoryCount)} public repositories`, cx, height * 0.24, height * 0.054, "#ffffff", 750);
    text(ctx, "Top public projects by stars", cx, height * 0.34, height * 0.026, "#aebfcd", 500);
    data.repositories.slice(0, 3).forEach((repo, index) => {
      const y = height * 0.46 + index * height * 0.14;
      rounded(ctx, pad, y - height * 0.04, width - pad * 2, height * 0.1, 18, "rgba(255,255,255,.075)");
      text(ctx, repo.name, pad + height * 0.035, y, height * 0.027, "#f8fafc", 650, "left");
      text(ctx, `★ ${format(repo.stargazers_count)}`, width - pad - height * 0.035, y, height * 0.025, "#fcd34d", 600, "right");
    });
    text(ctx, `${data.repositoriesScanned} repositories scanned for activity and languages`, cx, height * 0.91, height * 0.021, "#9aabba", 400);
  } else if (scene === 6) {
    text(ctx, "ACTIVITY", cx, height * 0.12, height * 0.036, "#a7f3d0", 700);
    const leftX = pad; const rightX = width - pad;
    numberCard(ctx, leftX, height * 0.28, width * 0.42, "Most active month", data.mostActiveMonth ? `${data.mostActiveMonth.label} · ${format(data.mostActiveMonth.commits)}` : "Unavailable", "#34d399");
    numberCard(ctx, rightX - width * 0.42, height * 0.28, width * 0.42, "Most active weekday", data.mostActiveWeekday ? `${data.mostActiveWeekday.label} · ${format(data.mostActiveWeekday.commits)}` : "Unavailable", "#a78bfa");
    const chartX = pad; const chartY = height * 0.65; const chartW = width - pad * 2; const chartH = height * 0.14;
    const max = Math.max(1, ...data.weekdayCommits);
    if (data.activityAvailable) data.weekdayCommits.forEach((count, index) => {
      const gap = chartW * 0.025; const barW = (chartW - gap * 6) / 7; const barH = Math.max(height * 0.006, count / max * chartH);
      rounded(ctx, chartX + index * (barW + gap), chartY + chartH - barH, barW, barH, Math.min(10, barW / 3), COLORS[index]);
      text(ctx, ["S", "M", "T", "W", "T", "F", "S"][index], chartX + index * (barW + gap) + barW / 2, chartY + chartH + height * 0.035, height * 0.018, "#9aabba", 500);
    });
  }

  ctx.restore();
  ctx.globalAlpha = 1;
}

export function renderWrappedFrame(canvas: HTMLCanvasElement, data: WrappedData, avatar: CanvasImageSource | null, time: number) {
  const ctx = canvas.getContext("2d", { alpha: false });
  if (!ctx) return;
  const width = canvas.width; const height = canvas.height;
  const gradient = ctx.createLinearGradient(0, 0, width, height);
  gradient.addColorStop(0, "#071521"); gradient.addColorStop(0.55, "#102b35"); gradient.addColorStop(1, "#10152e");
  ctx.fillStyle = gradient; ctx.fillRect(0, 0, width, height);
  const scene = Math.min(WRAPPED_SCENES.length - 1, Math.floor(Math.max(0, time) / WRAPPED_SCENE_SECONDS));
  const local = clamp((time - scene * WRAPPED_SCENE_SECONDS) / WRAPPED_SCENE_SECONDS);
  const eased = 1 - Math.pow(1 - local, 3);
  const widthScale = width / 1920;
  const glow = ctx.createRadialGradient(width * (0.18 + 0.64 * (scene / 7)), height * 0.35, 0, width * 0.5, height * 0.48, Math.max(width, height) * 0.75);
  glow.addColorStop(0, `${COLORS[scene]}18`); glow.addColorStop(1, "rgba(8,15,28,0)");
  ctx.fillStyle = glow; ctx.fillRect(0, 0, width, height);
  ctx.globalAlpha = 0.28;
  for (let i = 0; i < 22; i++) {
    const x = ((i * 479 + scene * 117) % 997) / 997 * width;
    const y = ((i * 271 + scene * 89) % 991) / 991 * height;
    const radius = Math.max(1.5, widthScale * (2 + (i % 3)));
    ctx.fillStyle = i % 2 ? "#d1fae5" : "#bae6fd"; ctx.beginPath(); ctx.arc(x, y, radius, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
  drawSceneContent(ctx, data, scene, avatar, eased);
  text(ctx, `${String(scene + 1).padStart(2, "0")} / ${WRAPPED_SCENES.length}`, width * 0.94, height * 0.055, height * 0.018, "rgba(226,232,240,.6)", 500, "right");
  const progress = clamp(time / WRAPPED_DURATION);
  rounded(ctx, width * 0.08, height * 0.94, width * 0.84, Math.max(3, height * 0.006), 10, "rgba(255,255,255,.1)");
  rounded(ctx, width * 0.08, height * 0.94, width * 0.84 * progress, Math.max(3, height * 0.006), 10, "#34d399");
}
