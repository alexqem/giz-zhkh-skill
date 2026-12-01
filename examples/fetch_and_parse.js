// Сниппет для консоли браузера на странице ГИС ЖКХ (same-origin, куки сессии уже есть).
// Возвращает компактную историю начислений и платежей. Проверено 01.12.2026.
//
// Вставь в browse.eval(tab=<вкладка ГИС ЖКХ>, expression=<этот код>) либо в DevTools Console.

const API_CHARGES = '/bills/api/rest/services/bills/payment/documents/accrual/history/search;page=1;itemsPerPage=100';
const API_DOC = '/bills/api/rest/services/bills/payment/documents/';
const API_PAY = '/bills/api/rest/services/acquiring/order/notifications/history/search;pageIndex=1;elementsPerPage=100';
const PREMISE_GUID = '<guid помещения из поиска>'; // например из URL_CHARGES / карточки объекта

(async () => {
  const headers = (state) => ({
    'Content-Type': 'application/json;charset=UTF-8',
    'Accept': 'application/json; charset=utf-8',
    'State-Guid': state
  });

  // --- Начисления ---
  const listRes = await fetch(API_CHARGES, {
    method: 'POST', headers: headers('/charges/history'), credentials: 'include',
    body: JSON.stringify({
      linkStatuses: [], paymentDocumentStatus: null, paymentDocumentGuid: null,
      accountGuid: null,
      premise: { type: 'APARTMENT', guid: PREMISE_GUID },
      periodFrom: { year: 2026, month: 1 },
      periodTo: { year: 2026, month: 12 },
      useReadOnlyDataSource: true
    })
  });
  const list = await listRes.json();

  const charges = [];
  for (const doc of list.items || []) {
    const full = await (await fetch(API_DOC + doc.guid, {
      headers: headers('/charges/history'), credentials: 'include'
    })).json();

    // Названия услуг лежат здесь, а не в mainMunicipalServiceCharges[].serviceName
    const names = {};
    for (const rec of (full.paymentRecalculationInformation?.mainMunicipalRecalculationPaymentServiceInformation || [])) {
      const code = rec.mainMunicipalService?.code;
      if (code) names[code] = rec.mainMunicipalService?.mainMunicipalServiceName;
    }

    const norms = {};
    for (const ref of (full.paymentReferenceInformation?.mainMunicipalPaymentReferenceInformation || [])) {
      const code = ref.service?.code;
      if (code) norms[code] = ref.serviceInformation?.individualConsumptionNorm;
    }

    for (const c of (full.paymentServiceCharges?.mainMunicipalServiceCharges || [])) {
      const code = c.service?.code;
      charges.push({
        docId: doc.paymentDocumentId,
        year: c.periodYear ?? doc.year,
        month: c.periodMonth ?? doc.month,
        serviceCode: code,
        serviceName: names[code] || null,
        norm: norms[code] || null,
        volume: Number(c.individualConsumption || 0),
        tariff: Number(c.tariff || 0),
        charged: c.charged,
        adjustment: c.adjustment,
        total: c.total,
        source: API_CHARGES
      });
    }

    // Перерасчёты отдельной строкой с основанием
    for (const rec of (full.paymentRecalculationInformation?.mainMunicipalRecalculationPaymentServiceInformation || [])) {
      charges.push({
        docId: doc.paymentDocumentId,
        year: doc.year, month: doc.month,
        serviceCode: rec.mainMunicipalService?.code,
        serviceName: rec.mainMunicipalService?.mainMunicipalServiceName,
        recalculationReason: rec.serviceInformation?.recalculationReason,
        adjustment: rec.serviceInformation?.sum,
        source: API_DOC + doc.guid
      });
    }
  }

  // --- Платежи ---
  const payRes = await fetch(API_PAY, {
    method: 'POST', headers: headers('/payment/history'), credentials: 'include',
    body: JSON.stringify({
      dateFrom: '01.12.2025', dateTo: '01.12.2026', onlinePayment: null, statuses: [],
      sortCriteria: { sortedBy: 'orderDate', asceding: false },
      useReadOnlyDataSource: true
    })
  });
  const pay = await payRes.json();

  const payments = (pay.notifications || []).map(n => ({
    date: n.orderDate,
    sum: n.sum,
    status: n.status,
    organization: n.organizationReceivedPayment?.fullName,
    documentId: n.paymentDocumentId,
    account: n.accountNumber || n.accountNumberGisHcs || n.accountServiceId,
    online: n.onlinePayment,
    source: API_PAY
  }));

  return { documents: (list.items || []).length, charges, payments };
})();
