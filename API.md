# API и разметка данных ГИС ЖКХ

Все запросы выполняются из контекста страницы ГИС ЖКХ (same-origin, с куками сессии `credentials: 'include'`), заголовок `State-Guid` равен `/charges/history` либо `/payment/history`. Ответ — JSON.

## 0. Как автоматически получить `premise.guid` на `URL_CHARGES`

Искать GUID помещения вручную не нужно. На открытой странице `https://my.dom.gosuslugi.ru/citizen-cabinet/#!/charges/history` он достаётся одним из двух способов:

1. **Из Angular-модели комбобокса «Адрес»** прямо в DOM:
   ```js
   const scopeEl = document.querySelector('[ng-model*="premise"], select, .select2-container');
   // либо обходом angular.element(document.body).scope() в main world
   ```
2. **Через перехват первого запроса при клике «Найти»** (`tools.browse.network`): страница сама отправляет `POST .../accrual/history/search` с заполненным объектом `premise: { type: "APARTMENT", guid: "<uuid>" }`.

## 1. История начислений — `URL_CHARGES`

### Запрос списка платёжных документов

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
  "periodFrom": { "year": 2026, "month": 7 },
  "useReadOnlyDataSource": true
}
```

- Период `periodFrom`..`periodTo` разбивать на окна по **6 месяцев** (или запрашивать до 12 месяцев) назад от текущей даты на глубину `MONTHS` из опроса.
- Если вернулось ровно `100` записей — запрашивать `page=2`, `page=3` и т.д.

### Ответ — список документов (`items[]`)

| Поле | Что брать |
|---|---|
| `guid` | идентификатор для запроса полного документа |
| `paymentDocumentId` | номер платёжного документа (напр. `00АА000000-01-0001`) |
| `year`, `month` | расчётный период |
| `status` | статус (`INVOICED` и др.) |
| `total` | начислено за период по документу |
| `totalWithDebtAndAdvance` | итого к оплате с учётом долга/аванса |
| `accountGuid`, `accountNumber`, `accountNumberGisHcs` | номера лицевого счёта и ЕЛС |
| `receiver.legalEntity.fullName`, `.inn`, `.ogrn` | исполнитель / получатель платежа |

### Полный платёжный документ

```
GET /bills/api/rest/services/bills/payment/documents/<guid>
State-Guid: /charges/history
```

#### А. Параметры имущества (`propertyHistory`)

| Путь | Описание |
|---|---|
| `totalSquare` (если `null` — `calcShares[0].totalSquare`) | общая площадь, м² |
| `residentialSquare` | жилая площадь, м² (`null`, если не указана поставщиком) |
| `heatedSquare` | отапливаемая площадь, м² |
| `livingCount` | число зарегистрированных/проживающих (`null`, если не указано — не подставлять `1`) |
| `calcShares[0].shareSize` | размер доли собственности |
| `accountNumber`, `accountNumberGisHcs` | ЛС поставщика и ЕЛС ГИС ЖКХ |
| `individualMeteringDeviceIndicationInformations[]` | показания ИПУ: `meteringDevice` (номер прибора), `previousMonthIndications` (показание), `individualMeteringDeviceIndicationInformationServices[].name` (коммунальная услуга) |

#### Б. Начисления по всем типам услуг (`paymentServiceCharges`)

Внутри `paymentServiceCharges` проверять **все 4 массива**, чтобы не потерять содержание жилья, капремонт, домофон и пени:

1. `mainMunicipalServiceCharges[]` — коммунальные услуги (ХВС, ГВС, водоотведение, электроэнергия, газ, отопление, ТКО).
2. `housingServiceCharges[]` — жилищные услуги (содержание жилого помещения, текущий ремонт, СОИ, взнос на капремонт).
3. `additionalServiceTypeCharges[]` — дополнительные услуги (домофон, ОПУ, охрана, радио, антенна).
4. `penaltiesServiceCharges[]` — пени и неустойки.

Поля каждой строки начисления:

| Поле | Описание |
|---|---|
| `periodYear`, `periodMonth` | период (если `null` — брать `doc.year`, `doc.month`) |
| `tariff` | тариф (приходит строкой — приводить к `Number`) |
| `individualConsumption` / `quantity` | индивидуальный объём потребления (строка → `Number`) |
| `houseOverallNeeds` | объём на общедомовые нужды (СОИ) |
| `charged` | начислено за расчётный период |
| `adjustment` | сумма перерасчёта |
| `grant` | льготы / субсидии |
| `total` | итого по услуге |
| `service.code` | внутренний код услуги в справочнике поставщика |

#### В. Где брать названия услуг, нормативы и причины перерасчёта

В строках `mainMunicipalServiceCharges[]` поле `serviceName` часто равно `null`. Название услуги определяется по цепочке:

1. `c.service?.serviceName || c.municipalService?.name || c.housingService?.serviceName || c.additionalService?.serviceName`
2. Словарь перерасчётов `paymentRecalculationInformation.mainMunicipalRecalculationPaymentServiceInformation[]`: по совпадению `service.code` брать `mainMunicipalService.mainMunicipalServiceName`, а также `serviceInformation.recalculationReason` (например, `Актуализация данных`) и `serviceInformation.sum`.
3. Список услуг получателя `paymentReceiverWithServicesDTOList[].services[]` (`serviceName`, `serviceType`).

Нормативы потребления лежат в `paymentReferenceInformation.mainMunicipalPaymentReferenceInformation[]`: по `service.code` брать `serviceInformation.individualConsumptionNorm` и `serviceInformation.individualConsumptionCurrentValue`.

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

Даты `dateFrom` и `dateTo` вычисляются в формате `ДД.ММ.ГГГГ` на глубину `MONTHS` от текущей даты. Если вернулось `100` элементов — увеличивать `pageIndex`.

### Ответ (`notifications[]`)

| Поле | Что парсить |
|---|---|
| `orderDate` | дата платежа (`ДД.ММ.ГГГГ`) |
| `guid` | идентификатор записи |
| `sum` | сумма платежа, руб. |
| `status` | `NEW`, `PREACKNOWLEDGED`, `ACKNOWLEDGED`, `PARTIALLY_ACKNOWLEDGED` и др. |
| `organizationReceivedPayment.fullName` | организация / банк, принявший оплату |
| `paymentDocumentId` | номер платёжного документа (может быть `null`) |
| `accountNumber`, `accountNumberGisHcs`, `accountServiceId` | номер лицевого счёта / ЕЛС / ИЖКУ |
| `onlinePayment` | признак онлайн-оплаты (`true`/`false`) |
| `annulmentReason` | причина аннулирования (если есть) |

Поле `total` в ответе отсутствует — общую сумму и помесячные итоги считает агент.

## 3. HTML-селекторы (запасной вариант, если API недоступен)

| Элемент | Селектор | Назначение |
|---|---|---|
| Выводить по 100 | `select#count` (значения `10`, `20`, `30`, `50`, `100`) | обе страницы |
| Дата «от» | `input[name="efVpdStartDate"]` | обе страницы |
| Дата «до» | `input[name="efVpdEndDate"]` | обе страницы |
| Кнопка поиска | `button` с текстом `Найти` | обе страницы |
| Таблица платежей | `table` с заголовком `Дата платежа` | `URL_PAYMENTS` |
| Фильтры начислений | комбобоксы `Адрес`, `Номер лицевого счета`, `Идентификатор платежного документа`, `Статус документа` | `URL_CHARGES` |
