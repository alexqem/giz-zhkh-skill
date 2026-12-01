# API и разметка данных ГИС ЖКХ

Проверено в авторизованном Chrome 01.12.2026 на двух страницах-константах. Все запросы — same-origin, с куками сессии (`credentials: 'include'`), заголовок `State-Guid` равен (`/charges/history` либо `/payment/history`). Ответ — JSON.

## 1. История начислений — `URL_CHARGES`

### Запрос

```
POST /bills/api/rest/services/bills/payment/documents/accrual/history/search;page=1;itemsPerPage=100
Content-Type: application/json;charset=UTF-8
Accept: application/json; charset=utf-8
State-Guid: /charges/history
```

Тело:

```json
{
  "linkStatuses": [],
  "paymentDocumentStatus": null,
  "paymentDocumentGuid": null,
  "accountGuid": null,
  "premise": { "type": "APARTMENT", "guid": "<guid помещения>" },
  "periodTo":   { "year": 2026, "month": 12 },
  "periodFrom": { "year": 2026, "month": 1 },
  "useReadOnlyDataSource": true
}
```

Менять только `periodFrom`/`periodTo` и `itemsPerPage`. Интерфейс по умолчанию шлёт окно в 6 месяцев, но API принимает и 12: проверено — 57 документов за 2026 год одним запросом.

### Ответ — список документов

`items[]`, у каждого элемента:

| Поле | Что брать |
|---|---|
| `guid` | для запроса полного документа |
| `paymentDocumentId` | идентификатор платежного документа, напр. `00НВ261640-24-6111` |
| `year`, `month` | период начисления |
| `status` | `INVOICED` и др. |
| `total` | начислено по документу |
| `totalWithDebtAndAdvance` | всего с долгом/авансом |
| `accountGuid`, `accountNumber`, `accountNumberGisHcs` | счёт |
| `receiver.legalEntity.fullName`, `.inn`, `.ogrn` | получатель |
| `linkStatus` | статус связи документа |

### Полный документ

```
GET /bills/api/rest/services/bills/payment/documents/<guid>
State-Guid: /charges/history
```

Полезные поля:

| Путь | Что парсить |
|---|---|
| `year`, `month`, `paymentDocumentId`, `status` | шапка документа |
| `totalSquare`, `residentialSquare`, `heatedSquare`, `livingCount` | площади и число проживающих |
| `calcShares[].totalSquare`, `calcShares[].shareSize`, `.apartmentGuid` | доля и площадь помещения |
| `house.address.*` | адрес дома |
| `receiver.legalEntity.fullName/inn/ogrn` | получатель |
| `paymentReceiverWithServicesDTOList[].services[].serviceName` | **названия услуг** (в `charges` поле `serviceName` пустое — брать отсюда) |
| `paymentServiceCharges.mainMunicipalServiceCharges[]` | строки начислений |
| `paymentServiceCharges.mainMunicipalServiceCharges[].tariff` | тариф (строка) |
| `...[].individualConsumption` | объём по прибору (строка) |
| `...[].houseOverallNeeds` | объём по общедомовым нуждам |
| `...[].charged` | начислено |
| `...[].adjustment` | сумма перерасчёта |
| `...[].total` | итого по строке |
| `...[].periodYear`, `periodMonth` | период строки |
| `...[].service.code` | код услуги: `1.1` ХВС, `3.1` водоотведение, `4.737/4.738` электро, `5.1` газ, `7.2` ТКО — код не сопоставляй с названием напрямую, бери имя через `mainMunicipalServiceName` |
| `paymentRecalculationInformation.mainMunicipalRecalculationPaymentServiceInformation[]` | перерасчёты |
| `...[].serviceInformation.recalculationReason` | основание, напр. `Актуализация данных` |
| `...[].serviceInformation.sum` | сумма перерасчёта |
| `...[].mainMunicipalService.mainMunicipalServiceName` | название услуги в перерасчёте |
| `paymentReferenceInformation.mainMunicipalPaymentReferenceInformation[]` | нормативы и текущие показания |
| `...[].serviceInformation.individualConsumptionNorm` | норматив, напр. `7.46` м³/чел. |
| `...[].serviceInformation.individualConsumptionCurrentValue` | текущее показание/объём |
| `individualMeteringDeviceIndicationInformations[]` | показания приборов |
| `...[].meteringDevice` | номер ИПУ |
| `...[].previousMonthIndications` | показание |
| `...[].individualMeteringDeviceIndicationInformationServices[].name` | услуга прибора, напр. `Холодное водоснабжение` |

### Важно

- Названия услуг в `mainMunicipalServiceCharges[].serviceName` — `null`. Имя бери из `paymentRecalculationInformation[].mainMunicipalService.mainMunicipalServiceName` или из `paymentReceiverWithServicesDTOList[].services[].serviceName`.
- `totalSquare` в шапке бывает `null` — тогда бери `calcShares[0].totalSquare`.
- `livingCount` бывает `null` — не подставляй 1, пиши «не указано».
- Объём и тариф приходят строками — приводи к числу перед сравнением.

## 2. История платежей — `URL_PAYMENTS`

### Запрос

```
POST /bills/api/rest/services/acquiring/order/notifications/history/search;pageIndex=1;elementsPerPage=100
Content-Type: application/json;charset=UTF-8
Accept: application/json; charset=utf-8
State-Guid: /payment/history
```

Тело:

```json
{
  "dateFrom": "01.12.2025",
  "dateTo": "01.12.2026",
  "onlinePayment": null,
  "statuses": [],
  "sortCriteria": { "sortedBy": "orderDate", "asceding": false },
  "useReadOnlyDataSource": true
}
```

### Ответ

`notifications[]`:

| Поле | Что парсить |
|---|---|
| `orderDate` | дата платежа, `ДД.ММ.ГГГГ` |
| `guid` | идентификатор записи |
| `sum` | сумма |
| `status` | `NEW`, `PREACKNOWLEDGED`, `ACKNOWLEDGED`, `PARTIALLY_ACKNOWLEDGED` и др. |
| `organizationReceivedPayment.fullName` | организация, через которую внесена оплата |
| `paymentDocumentId` | номер платежного документа (может быть `null`) |
| `accountNumber`, `accountNumberGisHcs`, `accountServiceId` | счёт/услуга |
| `onlinePayment` | онлайн или нет |
| `annulmentReason` | причина аннулирования |

`notifications` — плоский список без `total`; сумму считай агент.

## 3. HTML-разметка страниц (если API недоступен)

| Элемент | Селектор | Назначение |
|---|---|---|
| Выводить по 100 | `select#count` (опции `10/20/30/50/100`) | на обеих страницах |
| Дата «от» | `input[name="efVpdStartDate"]` | обе страницы |
| Дата «до» | `input[name="efVpdEndDate"]` | обе страницы |
| Кнопка поиска | `button` с текстом `Найти` | обе страницы |
| Таблица платежей | `table` с заголовком `Дата платежа` | `URL_PAYMENTS` |
| Поиск начислений | комбобокс `Адрес`, `Номер лицевого счета`, `Идентификатор платежного документа`, `Статус документа` | `URL_CHARGES` |

Приоритет: JSON API. HTML — только запасной путь, если API вернул HTML/ошибку.
