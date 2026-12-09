const form = document.querySelector("#route-form");
const fields = {
  start: {
    input: document.querySelector("#start-input"),
    results: document.querySelector("#start-results"),
    selected: document.querySelector("#start-selected"),
  },
  end: {
    input: document.querySelector("#end-input"),
    results: document.querySelector("#end-results"),
    selected: document.querySelector("#end-selected"),
  },
};
const message = document.querySelector("#form-message");
const calculateButton = document.querySelector("#calculate-button");
const resultCard = document.querySelector("#result-card");
const distanceValue = document.querySelector("#distance-value");
const routeSummary = document.querySelector("#route-summary");
const mapLink = document.querySelector("#map-link");
const NOMINATIM_URL = "https://nominatim.openstreetmap.org/search";
const OSRM_URL = "https://router.project-osrm.org/route/v1/driving";
const SEARCH_INTERVAL_MS = 1100;

const places = { start: null, end: null };
let lastSearchAt = 0;
let activeSearch = null;
let requestSequence = 0;

function showMessage(text, kind = "") {
  message.textContent = text;
  message.dataset.kind = kind;
}

function invalidatePlace(key) {
  places[key] = null;
  fields[key].selected.textContent = "";
  resultCard.hidden = true;
}

function formatDistance(meters) {
  if (meters < 1000) return `${Math.round(meters).toLocaleString("ko-KR")} m`;
  const kilometers = meters / 1000;
  const digits = kilometers < 10 ? 1 : 0;
  return `${kilometers.toLocaleString("ko-KR", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })} km`;
}

function makePlaceLabel(place) {
  return place.name || place.display_name.split(",")[0];
}

function choosePlace(key, place) {
  places[key] = {
    lat: Number(place.lat),
    lon: Number(place.lon),
    label: makePlaceLabel(place),
  };
  fields[key].input.value = places[key].label;
  fields[key].selected.textContent = place.display_name;
  fields[key].results.hidden = true;
  fields[key].results.replaceChildren();
  showMessage("");
}

function renderResults(key, results) {
  const container = fields[key].results;
  container.replaceChildren();
  if (results.length === 0) {
    showMessage("검색 결과가 없어요. 다른 이름으로 검색해 주세요.", "error");
    container.hidden = true;
    return;
  }

  for (const place of results) {
    const option = document.createElement("button");
    option.type = "button";
    option.className = "suggestion";
    option.setAttribute("role", "option");

    const name = document.createElement("span");
    name.className = "suggestion-name";
    name.textContent = makePlaceLabel(place);

    const detail = document.createElement("span");
    detail.className = "suggestion-detail";
    detail.textContent = place.display_name;
    option.append(name, detail);
    option.addEventListener("click", () => choosePlace(key, place));
    container.append(option);
  }
  container.hidden = false;
  showMessage("검색 결과에서 정확한 장소를 선택해 주세요.", "info");
}

async function searchPlace(key) {
  const query = fields[key].input.value.trim();
  if (!query) {
    showMessage("장소 이름을 입력해 주세요.", "error");
    fields[key].input.focus();
    return;
  }

  invalidatePlace(key);
  if (activeSearch) activeSearch.abort();
  const controller = new AbortController();
  activeSearch = controller;
  const searchId = ++requestSequence;
  fields[key].results.hidden = true;
  showMessage("장소를 검색하고 있어요…", "info");

  const wait = Math.max(0, SEARCH_INTERVAL_MS - (Date.now() - lastSearchAt));
  if (wait) await new Promise((resolve) => window.setTimeout(resolve, wait));
  if (controller.signal.aborted) return;

  lastSearchAt = Date.now();
  const params = new URLSearchParams({
    q: query,
    format: "jsonv2",
    limit: "5",
    addressdetails: "1",
    "accept-language": "ko",
  });

  try {
    const response = await fetch(`${NOMINATIM_URL}?${params}`, {
      headers: { Accept: "application/json" },
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`검색 서버 응답 오류 (${response.status})`);
    const results = await response.json();
    if (searchId !== requestSequence) return;
    renderResults(key, results);
  } catch (error) {
    if (error.name === "AbortError") return;
    console.error("Place search failed:", error);
    showMessage("장소 검색에 실패했어요. 잠시 후 다시 시도해 주세요.", "error");
  } finally {
    if (searchId === requestSequence) activeSearch = null;
  }
}

for (const [key, field] of Object.entries(fields)) {
  field.input.addEventListener("input", () => {
    if (places[key] && field.input.value.trim() !== places[key].label) {
      invalidatePlace(key);
    }
  });
  field.input.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      searchPlace(key);
    }
    if (event.key === "Escape") field.results.hidden = true;
  });
}

document.querySelectorAll("[data-search]").forEach((button) => {
  button.addEventListener("click", () => searchPlace(button.dataset.search));
});

document.addEventListener("click", (event) => {
  for (const field of Object.values(fields)) {
    if (!field.results.contains(event.target) && !field.input.contains(event.target)) {
      field.results.hidden = true;
    }
  }
});

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  resultCard.hidden = true;

  const missingPlace = Object.keys(fields).find((key) => !places[key]);
  if (missingPlace) {
    showMessage("각 장소를 검색한 뒤 검색 결과에서 선택해 주세요.", "error");
    fields[missingPlace].input.focus();
    return;
  }

  const { start, end } = places;
  calculateButton.disabled = true;
  calculateButton.querySelector("span").textContent = "경로를 찾고 있어요…";
  showMessage("", "");
  const params = new URLSearchParams({
    overview: "false",
    alternatives: "false",
    steps: "false",
  });
  const routeUrl = `${OSRM_URL}/${start.lon},${start.lat};${end.lon},${end.lat}?${params}`;

  try {
    const response = await fetch(routeUrl, { headers: { Accept: "application/json" } });
    if (!response.ok) throw new Error(`경로 서버 응답 오류 (${response.status})`);
    const data = await response.json();
    if (data.code !== "Ok" || !data.routes?.length) {
      showMessage("두 장소 사이의 경로를 찾을 수 없어요. 장소를 다시 확인해 주세요.", "error");
      return;
    }
    if (places.start !== start || places.end !== end) return;

    const route = data.routes[0];
    distanceValue.textContent = formatDistance(route.distance);
    routeSummary.textContent = `${start.label}에서 ${end.label}까지 · 자동차 경로`;
    const mapParams = new URLSearchParams({
      from: `${start.lat},${start.lon}`,
      to: `${end.lat},${end.lon}`,
      engine: "fossgis_osrm_car",
    });
    mapLink.href = `https://www.openstreetmap.org/directions?${mapParams}`;
    resultCard.hidden = false;
  } catch (error) {
    console.error("Route lookup failed:", error);
    showMessage("경로를 불러오지 못했어요. 잠시 후 다시 시도해 주세요.", "error");
  } finally {
    calculateButton.disabled = false;
    calculateButton.querySelector("span").textContent = "거리 확인하기";
  }
});
