// Рабочий сниппет для запуска внутри авторизованной вкладки ГИС ЖКХ (my.dom.gosuslugi.ru).
// Вызов через browse.eval({ tab, world: "main", arg: { months: 12 }, expression: ... })
// либо напрямую в консоли браузера. Никаких захардкоженных дат и чужих GUID.

// === Константы страниц личного кабинета ГИС ЖКХ (куда переходит браузер) ===
const URL_PAYMENTS = 'https://my.dom.gosuslugi.ru/citizen-cabinet/#!/payment/history'; // История платежей («Выводить по 100»)
const URL_CHARGES  = 'https://my.dom.gosuslugi.ru/citizen-cabinet/#!/charges/history'; // История начислений (интервалы по 6 мес.)

// === Константы внутренних REST API ГИС ЖКХ (same-origin, вызываются через fetch) ===
const API_CHARGES_SEARCH  = '/bills/api/rest/services/bills/payment/documents/accrual/history/search'; // POST: поиск платёжных документов за период (;page=N;itemsPerPage=100)
const API_DOCUMENT        = '/bills/api/rest/services/bills/payment/documents/';                       // GET: полный платёжный документ по <guid> (услуги, тарифы, площади, ИПУ)
const API_PAYMENTS_SEARCH = '/bills/api/rest/services/acquiring/order/notifications/history/search';   // POST: история платежей (;pageIndex=N;elementsPerPage=100)

// === Заголовки маршрутизации ГИС ЖКХ (обязательный заголовок State-Guid) ===
const STATE_CHARGES  = '/charges/history'; // State-Guid для запросов начислений и документов
const STATE_PAYMENTS = '/payment/history'; // State-Guid для запросов истории платежей

(async (opts = {}) => {
  const MONTHS = Number(opts.months) || 12;
  const now = new Date();

  const headers = (state) => ({
    'Content-Type': 'application/json;charset=UTF-8',
    'Accept': 'application/json; charset=utf-8',
    'State-Guid': state
  });

  const pad2 = (n) => String(n).padStart(2, '0');
  const fmtDate = (d) => `${pad2(d.getDate())}.${pad2(d.getMonth() + 1)}.${d.getFullYear()}`;

  // 1. Автоопределение premise ({ type, guid }) из Angular-scope страницы URL_CHARGES, если не передано явно
  function detectPremise() {
    if (opts.premiseGuid) {
      return { type: opts.premiseType || 'APARTMENT', guid: opts.premiseGuid };
    }
    if (typeof angular !== 'undefined') {
      const nodes = document.querySelectorAll('[ng-model], [ng-controller], form');
      for (const node of nodes) {
        let s = angular.element(node).scope?.() || angular.element(node).isolateScope?.();
        while (s) {
          const cand = s.filter?.premise || s.searchFilter?.premise || s.model?.premise || s.premise;
          if (cand && cand.guid) return { type: cand.type || 'APARTMENT', guid: cand.guid };
          if (Array.isArray(s.premises) && s.premises[0]?.guid) {
            const p = s.premises[0];
            return { type: p.type || 'APARTMENT', guid: p.guid };
          }
          s = s.$parent;
        }
      }
    }
    throw new Error(`Не удалось автоматически определить premise.guid — откройте ${URL_CHARGES}, передайте opts.premiseGuid или нажмите «Найти» с перехватом network`);
  }

  // 2. Разбивка диапазона MONTHS на интервалы по 6 месяцев
  function buildSixMonthWindows(totalMonths) {
    const windows = [];
    let endY = now.getFullYear();
    let endM = now.getMonth() + 1;
    let remaining = totalMonths;
    while (remaining > 0) {
      const span = Math.min(6, remaining);
      let startDate = new Date(endY, endM - 1 - (span - 1), 1);
      windows.push({
        periodFrom: { year: startDate.getFullYear(), month: startDate.getMonth() + 1 },
        periodTo: { year: endY, month: endM }
      });
      const prevEnd = new Date(startDate.getFullYear(), startDate.getMonth() - 1, 1);
      endY = prevEnd.getFullYear();
      endM = prevEnd.getMonth() + 1;
      remaining -= span;
    }
    return windows;
  }

  const premise = detectPremise();
  const windows = buildSixMonthWindows(MONTHS);

  // 3. Сбор списка документов по 6-месячным окнам с пагинацией по 100
  const docMap = new Map();
  for (const win of windows) {
    let page = 1;
    while (true) {
      const url = `${API_CHARGES_SEARCH};page=${page};itemsPerPage=100`;
      const res = await fetch(url, {
        method: 'POST',
        headers: headers(STATE_CHARGES),
        credentials: 'include',
        body: JSON.stringify({
          linkStatuses: [],
          paymentDocumentStatus: null,
          paymentDocumentGuid: null,
          accountGuid: null,
          premise,
          periodFrom: win.periodFrom,
          periodTo: win.periodTo,
          useReadOnlyDataSource: true
        })
      });
      const data = await res.json();
      const items = data.items || [];
      for (const it of items) docMap.set(it.guid, it);
      if (items.length < 100) break;
      page += 1;
    }
  }

  // 4. Загрузка полных документов: начисления (все 4 группы) + история параметров имущества
  const charges = [];
  const propertyHistory = [];

  for (const doc of docMap.values()) {
    const docUrl = `${API_DOCUMENT}${doc.guid}`;
    const full = await (await fetch(docUrl, {
      headers: headers(STATE_CHARGES),
      credentials: 'include'
    })).json();

    const share = (full.calcShares && full.calcShares[0]) || {};
    propertyHistory.push({
      docId: full.paymentDocumentId,
      year: full.year,
      month: full.month,
      accountNumber: full.accountNumber,
      accountNumberGisHcs: full.accountNumberGisHcs,
      receiver: full.receiver?.legalEntity?.fullName || null,
      receiverInn: full.receiver?.legalEntity?.inn || null,
      totalSquare: full.totalSquare ?? share.totalSquare ?? null,
      residentialSquare: full.residentialSquare ?? null,
      heatedSquare: full.heatedSquare ?? null,
      livingCount: full.livingCount ?? null,
      shareSize: share.shareSize ?? null,
      meters: (full.individualMeteringDeviceIndicationInformations || []).map((m) => ({
        device: m.meteringDevice,
        indication: m.previousMonthIndications ?? m.currentMonthIndications ?? null,
        service: m.individualMeteringDeviceIndicationInformationServices?.[0]?.name || null
      })),
      source: docUrl
    });

    // Справочники названий, причин перерасчёта и нормативов внутри документа
    const recalcByCode = {};
    for (const r of (full.paymentRecalculationInformation?.mainMunicipalRecalculationPaymentServiceInformation || [])) {
      const code = r.mainMunicipalService?.code || r.service?.code;
      if (code) {
        recalcByCode[code] = {
          name: r.mainMunicipalService?.mainMunicipalServiceName || null,
          reason: r.serviceInformation?.recalculationReason || null,
          sum: r.serviceInformation?.sum ?? null
        };
      }
    }

    const normByCode = {};
    for (const ref of (full.paymentReferenceInformation?.mainMunicipalPaymentReferenceInformation || [])) {
      const code = ref.service?.code;
      if (code) normByCode[code] = ref.serviceInformation?.individualConsumptionNorm ?? null;
    }

    const receiverServices = [];
    for (const pr of (full.paymentReceiverWithServicesDTOList || [])) {
      for (const s of (pr.services || [])) {
        if (s.serviceName) receiverServices.push(s.serviceName);
      }
    }

    const groups = [
      ['MUNICIPAL', full.paymentServiceCharges?.mainMunicipalServiceCharges || []],
      ['HOUSING', full.paymentServiceCharges?.housingServiceCharges || []],
      ['ADDITIONAL', full.paymentServiceCharges?.additionalServiceTypeCharges || []],
      ['PENALTY', full.paymentServiceCharges?.penaltiesServiceCharges || []]
    ];

    for (const [groupName, rows] of groups) {
      rows.forEach((c, idx) => {
        const code = c.service?.code || null;
        const resolvedName =
          c.serviceName ||
          c.service?.serviceName ||
          c.municipalService?.name ||
          c.mainMunicipalService?.mainMunicipalServiceName ||
          c.housingService?.serviceName ||
          c.additionalService?.serviceName ||
          recalcByCode[code]?.name ||
          receiverServices[idx] ||
          null;

        charges.push({
          docId: full.paymentDocumentId,
          year: c.periodYear ?? full.year,
          month: c.periodMonth ?? full.month,
          group: groupName,
          serviceCode: code,
          serviceName: resolvedName,
          norm: code && normByCode[code] ? Number(normByCode[code]) : null,
          volume: c.individualConsumption != null ? Number(c.individualConsumption) : (c.quantity != null ? Number(c.quantity) : null),
          houseOverallNeeds: c.houseOverallNeeds != null ? Number(c.houseOverallNeeds) : null,
          tariff: c.tariff != null ? Number(c.tariff) : null,
          charged: c.charged ?? null,
          adjustment: c.adjustment ?? null,
          recalculationReason: (code && recalcByCode[code]?.reason) || null,
          grant: c.grant ?? null,
          total: c.total ?? null,
          source: docUrl
        });
      });
    }
  }

  // 5. История платежей с пагинацией по 100
  const startDate = new Date(now.getFullYear(), now.getMonth() - MONTHS, now.getDate());
  const dateFrom = fmtDate(startDate);
  const dateTo = fmtDate(now);
  const payments = [];
  let payPage = 1;
  while (true) {
    const payUrl = `${API_PAYMENTS_SEARCH};pageIndex=${payPage};elementsPerPage=100`;
    const payRes = await fetch(payUrl, {
      method: 'POST',
      headers: headers(STATE_PAYMENTS),
      credentials: 'include',
      body: JSON.stringify({
        dateFrom,
        dateTo,
        onlinePayment: null,
        statuses: [],
        sortCriteria: { sortedBy: 'orderDate', asceding: false },
        useReadOnlyDataSource: true
      })
    });
    const payData = await payRes.json();
    const list = payData.notifications || [];
    for (const n of list) {
      payments.push({
        date: n.orderDate,
        sum: n.sum,
        status: n.status,
        organization: n.organizationReceivedPayment?.fullName || null,
        documentId: n.paymentDocumentId || null,
        account: n.accountNumber || n.accountNumberGisHcs || n.accountServiceId || null,
        online: n.onlinePayment,
        annulmentReason: n.annulmentReason || null,
        source: payUrl
      });
    }
    if (list.length < 100) break;
    payPage += 1;
  }

  return {
    urls: { URL_PAYMENTS, URL_CHARGES },
    premise,
    monthsRequested: MONTHS,
    documentsCount: docMap.size,
    propertyHistory,
    charges,
    payments
  };
})();
