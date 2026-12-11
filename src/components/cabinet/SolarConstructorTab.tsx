import { useMemo, useState } from 'react';
import {
  BatteryCharging,
  Check,
  Cpu,
  Plus,
  ShoppingBag,
  Sliders,
  Sparkles,
  Sun,
  Trash2,
  Zap,
} from 'lucide-react';
import type { Product } from '../../types.ts';
import {
  calculateSolarConstructor,
  DEFAULT_BUSINESS_TARIFF_UAH,
  DEFAULT_RESIDENTIAL_TARIFF_UAH,
  matchConstructorEquipment,
  type ConstructorPresetId,
  type ConstructorSeasonMode,
} from '../../lib/calculators.ts';
import { formatUahFromUsd, type ExchangeRateDisplayMeta } from '../../lib/currency.ts';
import { tr } from '../../lib/i18n.ts';
import {
  calculateBusiness579Financing,
  calculateOschadbankInstallment,
  formatPlainUah,
  getProductMonthlyAnchor,
  OSCHAD_MAX_TERM_MONTHS,
} from '../../lib/installment.ts';
import {
  ENGINEER_INVERTER_SINGLE_PHASE_LIMIT_W,
  ENGINEER_THREE_PHASE_PER_PHASE_LIMIT_W,
  INVERTER_IDLE_WH_PER_HOUR,
} from '../../lib/engineerLoads.ts';
import { SmartImage } from '../SmartImage.tsx';
import { SliderNumberField } from '../SliderNumberField.tsx';
import { Badge } from '../ui/badge.tsx';
import { Button } from '../ui/button.tsx';
import { Card } from '../ui/card.tsx';
import { Input } from '../ui/input.tsx';

interface SolarConstructorTabProps {
  products: Product[];
  usdUahRate: number | null;
  rateMeta?: ExchangeRateDisplayMeta;
  onAddToCart: (product: Product) => void;
  onOpenLeadModal: (topic: string, estimatedTotalUsd?: number, notes?: string) => void;
}

type ObjectPresetId = ConstructorPresetId;
type SeasonMode = ConstructorSeasonMode;

interface LoadItem {
  id: string;
  nameUk: string;
  nameRu: string;
  watts: number;
  surgeMult: number;
  qty: number;
  hoursPerDay: number;
  critical: boolean;
}

const DEFAULT_LOADS: LoadItem[] = [
  { id: 'fridge', nameUk: 'Холодильник (середній цикл)', nameRu: 'Холодильник (средний цикл)', watts: 100, surgeMult: 4.0, qty: 1, hoursPerDay: 9, critical: true },
  { id: 'boiler_gas', nameUk: 'Газовий котел (плата + насос)', nameRu: 'Газовый котёл (плата + насос)', watts: 85, surgeMult: 2.9, qty: 1, hoursPerDay: 10, critical: true },
  { id: 'it_lights', nameUk: 'Wi-Fi, ONU, ноутбук, LED-освітлення', nameRu: 'Wi-Fi, ONU, ноутбук, LED-освещение', watts: 120, surgeMult: 1.2, qty: 1, hoursPerDay: 8, critical: true },
  { id: 'pump', nameUk: 'Насос свердловини / водопостачання', nameRu: 'Насос скважины / водоснабжения', watts: 800, surgeMult: 2.5, qty: 0, hoursPerDay: 1.5, critical: false },
  { id: 'ac', nameUk: 'Кондиціонер інверторний (9–12 BTU)', nameRu: 'Кондиционер инверторный (9–12 BTU)', watts: 500, surgeMult: 2.4, qty: 0, hoursPerDay: 5, critical: false },
  { id: 'kettle', nameUk: 'Електрочайник (3–4 хв/цикл)', nameRu: 'Электрочайник (3–4 мин/цикл)', watts: 2000, surgeMult: 1.0, qty: 1, hoursPerDay: 0.25, critical: false },
  { id: 'water_heater', nameUk: 'Бойлер електричний (50–80 л)', nameRu: 'Бойлер электрический (50–80 л)', watts: 1800, surgeMult: 1.0, qty: 0, hoursPerDay: 1.5, critical: false },
  { id: 'washer', nameUk: 'Пральна машина (~775 Вт·год/прання)', nameRu: 'Стиральная машина (~775 Вт·ч/стирка)', watts: 1800, surgeMult: 1.2, qty: 0, hoursPerDay: 0.5, critical: false },
  { id: 'stove', nameUk: 'Індукційна конфорка / духова шафа', nameRu: 'Индукционная конфорка / духовка', watts: 2000, surgeMult: 1.0, qty: 0, hoursPerDay: 0.5, critical: false },
  { id: 'ev_charger', nameUk: 'Зарядка електромобіля / верстат', nameRu: 'Зарядка электромобиля / станок', watts: 7000, surgeMult: 1.1, qty: 0, hoursPerDay: 2.0, critical: false },
];

const PRESET_CONFIGS: Record<
  ObjectPresetId,
  {
    uk: string;
    ru: string;
    img: string;
    phases: 1 | 3;
    autonomyHours: number;
    solarKw: number;
    tariffUah: number;
    activeLoads: Record<string, { qty: number; hours: number }>;
  }
> = {
  apartment: {
    uk: 'Квартира (ДБЖ)',
    ru: 'Квартира (ИБП)',
    img: '/assets/energocomfort/backup_deye_8kw.jpg',
    phases: 1,
    autonomyHours: 8,
    solarKw: 0,
    tariffUah: DEFAULT_RESIDENTIAL_TARIFF_UAH,
    activeLoads: {
      fridge: { qty: 1, hours: 8 },
      boiler_gas: { qty: 1, hours: 10 },
      it_lights: { qty: 1, hours: 8 },
      kettle: { qty: 1, hours: 0.4 },
      pump: { qty: 0, hours: 1 },
      ac: { qty: 0, hours: 4 },
      water_heater: { qty: 0, hours: 2 },
      washer: { qty: 0, hours: 1 },
      stove: { qty: 0, hours: 1 },
      ev_charger: { qty: 0, hours: 2 },
    },
  },
  house: {
    uk: 'Приватний будинок',
    ru: 'Частный дом',
    img: '/assets/energocomfort/house_6kw.png',
    phases: 3,
    autonomyHours: 10,
    solarKw: 10,
    tariffUah: DEFAULT_RESIDENTIAL_TARIFF_UAH,
    activeLoads: {
      fridge: { qty: 1, hours: 8 },
      boiler_gas: { qty: 1, hours: 12 },
      it_lights: { qty: 2, hours: 8 },
      pump: { qty: 1, hours: 1.5 },
      ac: { qty: 1, hours: 5 },
      kettle: { qty: 1, hours: 0.5 },
      water_heater: { qty: 1, hours: 2.5 },
      washer: { qty: 1, hours: 1 },
      stove: { qty: 0, hours: 1 },
      ev_charger: { qty: 0, hours: 2 },
    },
  },
  business: {
    uk: 'Офіс / Магазин',
    ru: 'Офис / Магазин',
    img: '/assets/energocomfort/office_16kw.png',
    phases: 3,
    autonomyHours: 6,
    solarKw: 20,
    tariffUah: DEFAULT_BUSINESS_TARIFF_UAH,
    activeLoads: {
      fridge: { qty: 2, hours: 10 },
      boiler_gas: { qty: 0, hours: 8 },
      it_lights: { qty: 4, hours: 10 },
      pump: { qty: 0, hours: 1 },
      ac: { qty: 3, hours: 7 },
      kettle: { qty: 1, hours: 0.8 },
      water_heater: { qty: 1, hours: 2 },
      washer: { qty: 0, hours: 1 },
      stove: { qty: 0, hours: 1 },
      ev_charger: { qty: 0, hours: 2 },
    },
  },
  factory: {
    uk: 'Виробництво / СТО',
    ru: 'Производство / СТО',
    img: '/assets/energocomfort/factory_110kw.png',
    phases: 3,
    autonomyHours: 4,
    solarKw: 50,
    tariffUah: 10.2,
    activeLoads: {
      fridge: { qty: 2, hours: 10 },
      boiler_gas: { qty: 1, hours: 10 },
      it_lights: { qty: 5, hours: 12 },
      pump: { qty: 1, hours: 3 },
      ac: { qty: 3, hours: 8 },
      kettle: { qty: 1, hours: 1 },
      water_heater: { qty: 1, hours: 3 },
      washer: { qty: 0, hours: 1 },
      stove: { qty: 0, hours: 1 },
      ev_charger: { qty: 2, hours: 4 },
    },
  },
};

export function SolarConstructorTab({
  products,
  usdUahRate,
  rateMeta,
  onAddToCart,
  onOpenLeadModal,
}: SolarConstructorTabProps) {
  const [preset, setPreset] = useState<ObjectPresetId>('house');
  const [phases, setPhases] = useState<1 | 3>(3);
  const [autonomyHours, setAutonomyHours] = useState(10);
  const [solarKw, setSolarKw] = useState(10);
  const [season, setSeason] = useState<SeasonMode>('spring_autumn');
  const [tariffUah, setTariffUah] = useState(4.32);
  const [simultaneity, setSimultaneity] = useState(0.65);

  const [loads, setLoads] = useState<LoadItem[]>(() =>
    DEFAULT_LOADS.map((item) => {
      const p = PRESET_CONFIGS.house.activeLoads[item.id];
      return p ? { ...item, qty: p.qty, hoursPerDay: p.hours } : item;
    }),
  );

  // Custom appliance creator
  const [customName, setCustomName] = useState('');
  const [customWatts, setCustomWatts] = useState('500');
  const [customHours, setCustomHours] = useState('3');
  const [addedProductId, setAddedProductId] = useState<string | null>(null);
  const [creditTermMonths, setCreditTermMonths] = useState<number>(OSCHAD_MAX_TERM_MONTHS);

  function applyPreset(nextPreset: ObjectPresetId) {
    const cfg = PRESET_CONFIGS[nextPreset];
    setPreset(nextPreset);
    setPhases(cfg.phases);
    setAutonomyHours(cfg.autonomyHours);
    setSolarKw(cfg.solarKw);
    setTariffUah(cfg.tariffUah);
    setLoads((prev) =>
      prev.map((item) => {
        const match = cfg.activeLoads[item.id];
        return match ? { ...item, qty: match.qty, hoursPerDay: match.hours } : item;
      }),
    );
  }

  function updateLoadQty(id: string, nextQty: number) {
    setLoads((prev) =>
      prev.map((item) => (item.id === id ? { ...item, qty: Math.max(0, Math.min(20, Math.round(nextQty))) } : item)),
    );
  }

  function updateLoadHours(id: string, hours: number) {
    setLoads((prev) =>
      prev.map((item) => (item.id === id ? { ...item, hoursPerDay: Math.max(0.1, Math.min(24, hours)) } : item)),
    );
  }

  function addCustomLoad() {
    const cleanName = customName.trim();
    const watts = Math.max(10, Math.min(50000, Number(customWatts) || 0));
    const hours = Math.max(0.2, Math.min(24, Number(customHours) || 1));
    if (!cleanName || watts <= 0) return;

    setLoads((prev) => [
      ...prev,
      {
        id: `custom-${Date.now()}`,
        nameUk: cleanName,
        nameRu: cleanName,
        watts,
        surgeMult: 1.2,
        qty: 1,
        hoursPerDay: hours,
        critical: true,
      },
    ]);
    setCustomName('');
  }

  function removeCustomLoad(id: string) {
    setLoads((prev) => prev.filter((item) => item.id !== id));
  }

  const baseCalc = useMemo(
    () =>
      calculateSolarConstructor({
        loads,
        simultaneity,
        autonomyHours,
        phases,
        solarKw,
        season,
        tariffUah,
        preset,
      }),
    [loads, simultaneity, autonomyHours, phases, solarKw, season, tariffUah, preset],
  );

  const matchedEquipment = useMemo(
    () =>
      matchConstructorEquipment({
        products,
        recommendedInverterKw: baseCalc.recommendedInverterKw,
        recommendedBatteryKwh: baseCalc.recommendedBatteryKwh,
        phases,
        solarKw,
      }),
    [products, baseCalc.recommendedInverterKw, baseCalc.recommendedBatteryKwh, phases, solarKw],
  );

  const calc = useMemo(
    () => ({
      ...baseCalc,
      panelsCount: matchedEquipment.panelsCount,
      roofAreaM2: matchedEquipment.roofAreaM2,
    }),
    [baseCalc, matchedEquipment.panelsCount, matchedEquipment.roofAreaM2],
  );

  const isBusinessPreset = preset === 'business' || preset === 'factory';
  const effectiveRate = usdUahRate && usdUahRate > 0 ? usdUahRate : 42;
  const estimatedEquipmentUah =
    matchedEquipment.estimatedEquipmentUsd > 0
      ? Math.round(matchedEquipment.estimatedEquipmentUsd * effectiveRate)
      : 0;

  const creditPlan = useMemo(
    () =>
      calculateOschadbankInstallment({
        priceUah: estimatedEquipmentUah,
        termMonths: creditTermMonths,
      }),
    [estimatedEquipmentUah, creditTermMonths],
  );

  const businessPlan = useMemo(
    () =>
      calculateBusiness579Financing({
        priceUah: estimatedEquipmentUah,
        termMonths: Math.min(60, Math.max(12, creditTermMonths)),
        annualRatePct: 7,
      }),
    [estimatedEquipmentUah, creditTermMonths],
  );

  const estimatedPaybackMonths =
    solarKw > 0 && calc.monthlySavingsUah > 0 && matchedEquipment.estimatedEquipmentUsd > 0 && usdUahRate
      ? Math.max(1, Math.round((matchedEquipment.estimatedEquipmentUsd * usdUahRate) / calc.monthlySavingsUah))
      : null;

  function handleSendConfigToEngineer() {
    const activeSummary = loads
      .filter((l) => l.qty > 0)
      .map((l) => `${tr(l.nameUk, l.nameRu)} ×${l.qty} (${l.watts} Вт, ${l.hoursPerDay} ${tr('год', 'ч')})`)
      .join('; ');
    const notes = [
      `${tr('Об’єкт', 'Объект')}: ${tr(PRESET_CONFIGS[preset].uk, PRESET_CONFIGS[preset].ru)} (${phases} ${tr('ф', 'ф')})`,
      `${tr('Навантаження', 'Нагрузка')}: ${calc.workingKw} кВт (${tr('пік', 'пик')} ${calc.peakSurgeKw} кВт), ${calc.dailyConsumptionKwh} кВт·год/добу`,
      `${tr('Рекомендовано', 'Рекомендовано')}: ${tr('інвертор', 'инвертор')} ${calc.recommendedInverterKw} кВт, АКБ ${calc.recommendedBatteryKwh} кВт·год (${autonomyHours} год), СЕС ${solarKw} кВт (${calc.panelsCount} × ${matchedEquipment.panelWatts} Вт)`,
      isBusinessPreset && businessPlan.eligible
        ? `${tr('Програма 5–7–9%', 'Программа 5–7–9%')}: ${businessPlan.termMonths} міс., платіж ~${formatPlainUah(businessPlan.monthlyPaymentUah)}/міс`
        : creditPlan.eligible
          ? `${tr('Розстрочка Ощадбанк 0%', 'Рассрочка Ощадбанк 0%')}: ${creditTermMonths} міс., платіж ${formatPlainUah(creditPlan.year1MonthlyUah)}/міс${creditPlan.overMaxLimit ? `, внесок понад 480к: ${formatPlainUah(creditPlan.overLimitDownPaymentUah)}` : ''}`
          : '',
      estimatedPaybackMonths
        ? `${tr('Окупність обладнання', 'Окупаемость оборудования')}: ~${estimatedPaybackMonths} ${tr('міс.', 'мес.')}`
        : '',
      `${tr('Прилади', 'Приборы')}: ${activeSummary}`,
    ]
      .filter(Boolean)
      .join('\n');

    onOpenLeadModal(
      isBusinessPreset
        ? tr(
            `Конструктор Б2Б (5–7–9%): ${calc.recommendedInverterKw} кВт + АКБ ${calc.recommendedBatteryKwh} кВт·год`,
            `Конструктор Б2Б (5–7–9%): ${calc.recommendedInverterKw} кВт + АКБ ${calc.recommendedBatteryKwh} кВт·ч`,
          )
        : tr(
            `Конструктор кабінету (0%): ${calc.recommendedInverterKw} кВт + АКБ ${calc.recommendedBatteryKwh} кВт·год`,
            `Конструктор кабинета (0%): ${calc.recommendedInverterKw} кВт + АКБ ${calc.recommendedBatteryKwh} кВт·ч`,
          ),
      matchedEquipment.estimatedEquipmentUsd || undefined,
      notes,
    );
  }

  return (
    <div className="space-y-6">
      {/* Top Scenario Presets + Parameters */}
      <Card className="p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3.5 min-w-0">
            <SmartImage
              src={PRESET_CONFIGS[preset].img}
              alt={tr(PRESET_CONFIGS[preset].uk, PRESET_CONFIGS[preset].ru)}
              className="w-16 h-14 rounded-xl object-cover border border-slate-200 shrink-0 hidden sm:block"
            />
            <div className="min-w-0">
              <h2 className="text-base font-extrabold text-[#0d1f33] flex items-center gap-2">
                <Sliders className="w-4 h-4 text-[#1769aa]" />
                {tr('Персональний конструктор СЕС та резервного живлення', 'Персональный конструктор СЭС и резервного питания')}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {tr(
                  'Оберіть тип об’єкта, налаштуйте прилади та час автономності — система підбере інвертор, АКБ і покаже добовий баланс.',
                  'Выберите тип объекта, настройте приборы и время автономности — система подберёт инвертор, АКБ и покажет суточный баланс.',
                )}
              </p>
            </div>
          </div>

          <div className="w-full sm:w-56">
            <label htmlFor="constructor-scenario-select" className="block text-[11px] font-bold text-[#0d1f33] mb-1">
              {tr('Тип об’єкта', 'Тип объекта')}
            </label>
            <select
              id="constructor-scenario-select"
              value={preset}
              onChange={(e) => applyPreset(e.target.value as ObjectPresetId)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-bold text-[#0d1f33] focus:outline-none focus:border-[#1769aa]"
            >
              {(Object.keys(PRESET_CONFIGS) as ObjectPresetId[]).map((id) => (
                <option key={id} value={id}>
                  {tr(PRESET_CONFIGS[id].uk, PRESET_CONFIGS[id].ru)}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Sliders & Network Controls */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 pt-3 border-t border-slate-100">
          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80">
            <SliderNumberField
              id="constructor-autonomy-hours"
              label={tr('Автономність без світла', 'Автономность без света')}
              unit={tr('год', 'ч')}
              min={1}
              max={48}
              sliderMin={2}
              sliderMax={24}
              step={1}
              value={autonomyHours}
              onChange={setAutonomyHours}
              minLabel={`2 ${tr('год', 'ч')}`}
              midLabel={`12 ${tr('год', 'ч')}`}
              maxLabel={`24 ${tr('год', 'ч')}`}
            />
          </div>

          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80">
            <SliderNumberField
              id="constructor-solar-kw"
              label={tr('Сонячне поле', 'Солнечное поле')}
              unit="кВт"
              min={0}
              max={100}
              sliderMin={0}
              sliderMax={60}
              step={1}
              value={solarKw}
              onChange={setSolarKw}
              minLabel="0 кВт"
              midLabel="30 кВт"
              maxLabel="60 кВт"
            />
          </div>

          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80">
            <SliderNumberField
              id="constructor-simultaneity"
              label={tr('Одночасність приладів', 'Одновременность приборов')}
              unit="%"
              min={35}
              max={100}
              step={5}
              value={Math.round(simultaneity * 100)}
              onChange={(pct) => setSimultaneity(Math.round((pct / 100) * 100) / 100)}
              minLabel="35%"
              midLabel="65%"
              maxLabel="100%"
            />
          </div>

          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 space-y-2.5">
            <SliderNumberField
              id="constructor-tariff-uah"
              label={tr('Тариф (₴/кВт·год)', 'Тариф (₴/кВт·ч)')}
              unit="₴"
              min={1}
              max={30}
              sliderMin={1.5}
              sliderMax={15}
              step={0.1}
              value={tariffUah}
              onChange={setTariffUah}
            />
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <label className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#0d1f33] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={phases === 3}
                  onChange={(e) => setPhases(e.target.checked ? 3 : 1)}
                  className="w-3.5 h-3.5 rounded accent-[#1769aa] cursor-pointer"
                />
                <span>{tr('3Ф · 380В', '3Ф · 380В')}</span>
              </label>
              <select
                id="constructor-season-select"
                aria-label={tr('Сезон генерації', 'Сезон генерации')}
                value={season}
                onChange={(e) => setSeason(e.target.value as SeasonMode)}
                className="px-2 py-1 rounded border border-slate-300 bg-white text-[11px] font-bold text-[#0d1f33] focus:outline-none focus:border-[#1769aa]"
              >
                <option value="summer">{tr('Літо', 'Лето')}</option>
                <option value="spring_autumn">{tr('Весна/Осінь', 'Весна/Осень')}</option>
                <option value="winter">{tr('Зима', 'Зима')}</option>
              </select>
            </div>
          </div>
        </div>
      </Card>

      {/* Main Split: Appliances Left, Live Telemetry & Equipment Right */}
      <div className="grid grid-cols-1 lg:grid-cols-[1.15fr_1fr] gap-6 items-start">
        {/* Appliances & Loads Builder */}
        <Card className="p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-extrabold text-[#0d1f33]">
                {tr('Список приладів і навантажень', 'Список приборов и нагрузок')}
              </h3>
              <p className="text-[11px] text-slate-500">
                {tr('Увімкніть потрібну техніку та вкажіть годин на добу для точного розрахунку ємності АКБ.', 'Включите нужную технику и укажите часов в сутки для точного расчёта ёмкости АКБ.')}
              </p>
            </div>
            <Badge variant="info">
              {calc.activeCount} {tr('активних', 'активных')}
            </Badge>
          </div>

          <div className="space-y-2 max-h-[470px] overflow-y-auto pr-1">
            {loads.map((item) => {
              const active = item.qty > 0;
              const isCustom = item.id.startsWith('custom-');
              return (
                <div
                  key={item.id}
                  className={`p-3 rounded-xl border transition-colors flex flex-wrap items-center justify-between gap-2.5 ${
                    active ? 'border-[#1769aa]/40 bg-sky-50/40' : 'border-slate-200 bg-white opacity-80'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-xs font-bold text-[#0d1f33] leading-snug break-words">
                        {tr(item.nameUk, item.nameRu)}
                      </span>
                      {item.critical && (
                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">
                          {tr('ДБЖ', 'ИБП')}
                        </span>
                      )}
                      {item.surgeMult >= 2 && (
                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                          {tr('пуск', 'пуск')} ×{item.surgeMult}
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-500 font-mono mt-0.5">
                      {item.watts} Вт
                      {active ? ` · ${(Math.round(((item.watts * item.qty * item.hoursPerDay) / 1000) * 10) / 10)} кВт·год/добу` : ''}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {active && (
                      <label className="inline-flex items-center gap-1 text-[11px] text-slate-600">
                        <input
                          type="number"
                          min={0.1}
                          max={24}
                          step={0.5}
                          value={item.hoursPerDay}
                          onChange={(e) => updateLoadHours(item.id, Number(e.target.value) || 1)}
                          className="w-12 text-center font-mono font-bold border border-slate-300 rounded px-1 py-0.5 bg-white text-[#0d1f33]"
                        />
                        <span>{tr('г/д', 'ч/д')}</span>
                      </label>
                    )}

                    <div className="flex items-center gap-1.5">
                      <input
                        type="range"
                        min={0}
                        max={20}
                        step={1}
                        value={item.qty}
                        aria-label={tr(item.nameUk, item.nameRu)}
                        onChange={(e) => updateLoadQty(item.id, Number(e.target.value))}
                        className="w-16 accent-[#1769aa] cursor-pointer"
                      />
                      <input
                        type="number"
                        min={0}
                        max={20}
                        step={1}
                        value={item.qty}
                        aria-label={`${tr('Кількість', 'Количество')}: ${tr(item.nameUk, item.nameRu)}`}
                        onChange={(e) => updateLoadQty(item.id, Number(e.target.value) || 0)}
                        className="w-12 text-center font-mono text-xs font-extrabold text-[#0d1f33] border border-slate-300 rounded px-1 py-0.5 bg-white"
                      />
                    </div>

                    {isCustom && (
                      <button
                        type="button"
                        onClick={() => removeCustomLoad(item.id)}
                        className="p-1 text-red-500 hover:bg-red-50 rounded cursor-pointer"
                        title={tr('Видалити', 'Удалить')}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Add custom appliance */}
          <div className="pt-3 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-[1fr_84px_76px_auto] gap-2 items-center">
            <Input
              value={customName}
              onChange={(e) => setCustomName(e.target.value)}
              placeholder={tr('Свій прилад (напр. сервер / фрезер)', 'Свой прибор (напр. сервер / фрезер)')}
            />
            <Input
              type="number"
              min={10}
              max={50000}
              value={customWatts}
              onChange={(e) => setCustomWatts(e.target.value)}
              placeholder="Вт"
              className="font-mono"
            />
            <Input
              type="number"
              min={0.5}
              max={24}
              step={0.5}
              value={customHours}
              onChange={(e) => setCustomHours(e.target.value)}
              placeholder={tr('Год', 'Час')}
              className="font-mono"
            />
            <Button type="button" variant="outline" size="sm" onClick={addCustomLoad}>
              <Plus className="w-3.5 h-3.5" />
              {tr('Додати', 'Добавить')}
            </Button>
          </div>
        </Card>

        {/* Right: Live Results + 24h Chart + Catalog Match */}
        <div className="space-y-4">
          <Card className="p-5 bg-[#0d1f33] text-white border-0 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-sky-300 uppercase tracking-wider">
                {tr('Рекомендована конфігурація', 'Рекомендованная конфигурация')}
              </span>
              <Badge variant="warning">{phases} {tr('фази', 'фазы')}</Badge>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="p-3 rounded-xl bg-white/10">
                <div className="text-[11px] text-slate-300 flex items-center gap-1">
                  <Cpu className="w-3.5 h-3.5 text-[#f59e0b]" />
                  {tr('Інвертор', 'Инвертор')}
                </div>
                <div className="text-xl font-extrabold font-mono mt-1">{calc.recommendedInverterKw} кВт</div>
                <div className="text-[10px] text-slate-300">
                  {tr('робоче:', 'рабочее:')} {calc.workingKw} кВт · {tr('пік:', 'пик:')} {calc.peakSurgeKw} кВт
                </div>
              </div>

              <div className="p-3 rounded-xl bg-white/10">
                <div className="text-[11px] text-slate-300 flex items-center gap-1">
                  <BatteryCharging className="w-3.5 h-3.5 text-emerald-400" />
                  {tr('АКБ LiFePO4', 'АКБ LiFePO4')}
                </div>
                <div className="text-xl font-extrabold font-mono mt-1">{calc.recommendedBatteryKwh} кВт·год</div>
                <div className="text-[10px] text-slate-300">
                  {tr('на', 'на')} {autonomyHours} {tr('год без світла', 'ч без света')} (~{calc.neededAutonomyKwh} кВт·год)
                </div>
              </div>

              <div className="p-3 rounded-xl bg-white/10">
                <div className="text-[11px] text-slate-300 flex items-center gap-1">
                  <Sun className="w-3.5 h-3.5 text-amber-300" />
                  {tr('Сонячне поле', 'Солнечное поле')}
                </div>
                <div className="text-xl font-extrabold font-mono mt-1">
                  {solarKw > 0 ? `${solarKw} кВт` : tr('Без СЕС', 'Без СЭС')}
                </div>
                <div className="text-[10px] text-slate-300">
                  {solarKw > 0
                    ? `${calc.panelsCount} × ${matchedEquipment.panelWatts} Вт (~${calc.roofAreaM2} м²)`
                    : tr('режим резерву ДБЖ', 'режим резерва ИБП')}
                </div>
              </div>

              <div className="p-3 rounded-xl bg-white/10">
                <div className="text-[11px] text-slate-300 flex items-center gap-1">
                  <Zap className="w-3.5 h-3.5 text-sky-300" />
                  {tr('Добовий баланс', 'Суточный баланс')}
                </div>
                <div className="text-xl font-extrabold font-mono mt-1">{calc.coveragePct}%</div>
                <div className="text-[10px] text-slate-300">
                  {tr('спожив.', 'потр.')} {calc.dailyConsumptionKwh} / {tr('ген.', 'ген.')} {calc.dailySolarGenKwh} кВт·год
                </div>
              </div>
            </div>

            {/* 24h Hourly Generation vs Load Bars */}
            <div className="pt-2 border-t border-white/10">
              <div className="flex items-center justify-between text-[11px] text-slate-300 mb-2">
                <span>{tr('Симуляція доби 00:00–23:00 (сонце vs навантаження)', 'Симуляция суток 00:00–23:00 (солнце vs нагрузка)')}</span>
                {solarKw > 0 && (
                  <span className="font-mono font-bold text-emerald-300">
                    ~{calc.monthlySavingsUah.toLocaleString('uk-UA')} {tr('грн/міс', 'грн/мес')}
                    {estimatedPaybackMonths
                      ? ` · ~${estimatedPaybackMonths} ${tr('міс.', 'мес.')}`
                      : ''}
                  </span>
                )}
              </div>
              <div className="h-20 flex items-end gap-1">
                {calc.hourlySim.map((h) => {
                  const maxVal = Math.max(2, ...calc.hourlySim.map((x) => Math.max(x.pvKw, x.loadKw)));
                  const pvH = Math.round((h.pvKw / maxVal) * 100);
                  const loadH = Math.round((h.loadKw / maxVal) * 100);
                  return (
                    <div
                      key={h.hour}
                      className="flex-1 h-full flex items-end justify-center gap-[1px]"
                      title={`${String(h.hour).padStart(2, '0')}:00 · PV ${h.pvKw} кВт / Load ${h.loadKw} кВт`}
                    >
                      <div
                        className="w-1/2 rounded-t bg-amber-400/90 transition-all"
                        style={{ height: `${Math.max(pvH, solarKw > 0 ? 2 : 0)}%` }}
                      />
                      <div
                        className="w-1/2 rounded-t bg-sky-400/80 transition-all"
                        style={{ height: `${Math.max(loadH, 4)}%` }}
                      />
                    </div>
                  );
                })}
              </div>
              <div className="flex items-center justify-between text-[10px] text-slate-400 mt-1 font-mono">
                <span>00:00</span>
                <span>06:00</span>
                <span className="text-amber-300">12:00 (PV)</span>
                <span>18:00</span>
                <span>23:00</span>
              </div>
            </div>

            {/* Engineer Idle Drain & Phase Rule Strip */}
            <div className="rounded-xl bg-white/8 border border-white/10 p-3 text-[11px] text-sky-100 space-y-1">
              <div>
                • {tr('Власне споживання інвертора вже враховано:', 'Собственное потребление инвертора учтено:')}{' '}
                <strong className="font-mono text-white">+{INVERTER_IDLE_WH_PER_HOUR[phases]} {tr('Вт·год/год', 'Вт·ч/ч')}</strong> ({phases}Ф)
              </div>
              {phases === 3 ? (
                <div className="text-amber-200">
                  • {tr(
                    `Трифазне навантаження: тримайте споживання до ${(ENGINEER_THREE_PHASE_PER_PHASE_LIMIT_W / 1000).toFixed(1)} кВт на фазу (баланс для 10 кВт 3Ф).`,
                    `Трёхфазная нагрузка: держите потребление до ${(ENGINEER_THREE_PHASE_PER_PHASE_LIMIT_W / 1000).toFixed(1)} кВт на фазу (баланс для 10 кВт 3Ф).`,
                  )}
                </div>
              ) : (
                calc.workingKw * 1000 > ENGINEER_INVERTER_SINGLE_PHASE_LIMIT_W && (
                  <div className="text-amber-200">
                    • {tr(
                      `Робоче навантаження вище 5.5 кВт — інженер перевірить доцільність переходу на 3Ф.`,
                      `Рабочая нагрузка выше 5.5 кВт — инженер проверит целесообразность перехода на 3Ф.`,
                    )}
                  </div>
                )
              )}
            </div>

            {/* Oschadbank 0% (Home) vs Business 5-7-9% Credit Calculator inside Constructor */}
            {!isBusinessPreset && creditPlan.eligible && (
              <div className="rounded-xl bg-white/10 border border-amber-300/35 p-3.5 space-y-2.5">
                <div>
                  <div className="text-[10.5px] font-bold uppercase tracking-wide text-[#fbbf24]">
                    {tr('Держрозстрочка Ощадбанк 0% (1-й рік)', 'Госрассрочка Ощадбанк 0% (1-й год)')}
                  </div>
                  <div className="font-mono text-lg font-extrabold text-white tabular-nums">
                    {tr('Від', 'От')} {formatPlainUah(creditPlan.year1MonthlyUah)}/{tr('міс', 'мес')}
                  </div>
                </div>
                <SliderNumberField
                  id="constructor-credit-term"
                  label={tr('Строк розстрочки 0%', 'Срок рассрочки 0%')}
                  unit={tr('міс', 'мес')}
                  min={12}
                  max={120}
                  step={6}
                  value={creditTermMonths}
                  onChange={setCreditTermMonths}
                  variant="dark"
                  minLabel={`12 ${tr('міс', 'мес')}`}
                  maxLabel={`120 ${tr('міс', 'мес')}`}
                />
                <div className="text-[10.5px] text-sky-100/90 flex flex-wrap gap-x-4 gap-y-1 font-mono">
                  <span>{tr('Тіло кредиту:', 'Тело кредита:')} {formatPlainUah(creditPlan.creditPrincipalUah)}</span>
                  <span>{tr('Комісія 1.5%:', 'Комиссия 1.5%:')} {formatPlainUah(creditPlan.oneTimeCommissionUah)}</span>
                  {creditPlan.overMaxLimit && (
                    <span className="text-[#fbbf24]">
                      {tr('Внесок понад 480к:', 'Взнос свыше 480к:')} {formatPlainUah(creditPlan.overLimitDownPaymentUah)}
                    </span>
                  )}
                </div>
              </div>
            )}

            {isBusinessPreset && businessPlan.eligible && (
              <div className="rounded-xl bg-white/10 border border-amber-300/35 p-3.5 space-y-2.5">
                <div>
                  <div className="text-[10.5px] font-bold uppercase tracking-wide text-[#fbbf24]">
                    {tr('Бізнес-кредит «5–7–9%» (без ліміту 480к)', 'Бизнес-кредит «5–7–9%» (без лимита 480к)')}
                  </div>
                  <div className="font-mono text-lg font-extrabold text-white tabular-nums">
                    ~{formatPlainUah(businessPlan.monthlyPaymentUah)}/{tr('міс', 'мес')}
                  </div>
                </div>
                <SliderNumberField
                  id="constructor-business-term"
                  label={tr('Строк фінансування бізнесу', 'Срок финансирования бизнеса')}
                  unit={tr('міс', 'мес')}
                  min={12}
                  max={60}
                  step={6}
                  value={Math.min(60, creditTermMonths)}
                  onChange={setCreditTermMonths}
                  variant="dark"
                  minLabel={`12 ${tr('міс', 'мес')}`}
                  maxLabel={`60 ${tr('міс', 'мес')}`}
                />
                <div className="text-[10.5px] text-sky-100/90 flex flex-wrap gap-x-4 gap-y-1 font-mono">
                  <span>{tr('Тіло кредиту:', 'Тело кредита:')} {formatPlainUah(businessPlan.creditPrincipalUah)}</span>
                  <span>{tr('Ставка:', 'Ставка:')} ~7% / рік</span>
                </div>
              </div>
            )}
          </Card>

          {/* Matching Catalog Equipment */}
          <Card className="p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-extrabold text-[#0d1f33]">
                {tr('Підбір зі складу під ваш розрахунок', 'Подбор со склада под ваш расчёт')}
              </h3>
              {matchedEquipment.estimatedEquipmentUsd > 0 && (
                <div className="text-right">
                  {!isBusinessPreset && creditPlan.eligible && (
                    <div className="font-mono text-xs font-extrabold text-[#0b66b2] tabular-nums">
                      {tr('Від', 'От')} {formatPlainUah(creditPlan.year1MonthlyUah)}/{tr('міс', 'мес')}
                    </div>
                  )}
                  {isBusinessPreset && businessPlan.eligible && (
                    <div className="font-mono text-xs font-extrabold text-[#0b66b2] tabular-nums">
                      5–7–9%: ~{formatPlainUah(businessPlan.monthlyPaymentUah)}/{tr('міс', 'мес')}
                    </div>
                  )}
                  <span className="font-mono text-[11px] font-bold text-[#169374]">
                    ≈ {formatUahFromUsd(matchedEquipment.estimatedEquipmentUsd, usdUahRate)}
                  </span>
                </div>
              )}
            </div>

            <div className="space-y-2 text-xs">
              {[
                matchedEquipment.inverter && {
                  role: tr('Інвертор', 'Инвертор'),
                  product: matchedEquipment.inverter,
                  qtyLabel: '× 1',
                },
                matchedEquipment.battery && {
                  role: 'LiFePO4 АКБ',
                  product: matchedEquipment.battery,
                  qtyLabel: `× ${matchedEquipment.batteryUnits}`,
                },
                matchedEquipment.panel &&
                  calc.panelsCount > 0 && {
                    role: tr('Сонячні панелі', 'Солнечные панели'),
                    product: matchedEquipment.panel,
                    qtyLabel: `× ${calc.panelsCount}`,
                  },
              ]
                .filter((x): x is { role: string; product: Product; qtyLabel: string } => Boolean(x))
                .map(({ role, product, qtyLabel }) => {
                  const isAdded = addedProductId === product.id;
                  const monthlyAnchor = getProductMonthlyAnchor(product.price, usdUahRate, OSCHAD_MAX_TERM_MONTHS);
                  return (
                    <div
                      key={product.id}
                      className="p-2.5 rounded-xl border border-slate-200 flex items-center justify-between gap-2.5"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <SmartImage
                          src={product.img}
                          alt={product.title}
                          className="w-12 h-12 rounded-lg object-cover border border-slate-200 bg-slate-50 shrink-0"
                        />
                        <div className="min-w-0">
                          <div className="text-[10px] font-bold text-[#1769aa] uppercase">
                            {role} <span className="font-mono text-slate-500">{qtyLabel}</span>
                          </div>
                          <div className="font-bold text-[#0d1f33] leading-snug break-words">{product.title}</div>
                          <div className="text-[11px] font-mono text-slate-600 tabular-nums">
                            {monthlyAnchor.eligibleForInstallment && monthlyAnchor.monthlyUah ? (
                              <>
                                <span className="font-extrabold text-[#0b66b2]">
                                  {tr('Від', 'От')} {formatPlainUah(monthlyAnchor.monthlyUah)}/{tr('міс', 'мес')}
                                </span>
                                {' · '}
                                <span>{formatUahFromUsd(product.price, usdUahRate)} / шт</span>
                              </>
                            ) : (
                              <span>{formatUahFromUsd(product.price, usdUahRate)} / шт</span>
                            )}
                          </div>
                        </div>
                      </div>
                      <Button
                        type="button"
                        variant={isAdded ? 'primary' : 'outline'}
                        size="sm"
                        onClick={() => {
                          onAddToCart(product);
                          setAddedProductId(product.id);
                          window.setTimeout(() => setAddedProductId(null), 1500);
                        }}
                        className="shrink-0"
                      >
                        {isAdded ? <Check className="w-3.5 h-3.5" /> : <ShoppingBag className="w-3.5 h-3.5" />}
                        {isAdded ? tr('У кошику', 'В корзине') : tr('У кошик', 'В корзину')}
                      </Button>
                    </div>
                  );
                })}
            </div>

            <Button type="button" variant="primary" onClick={handleSendConfigToEngineer} className="w-full">
              <Sparkles className="w-4 h-4 text-[#f59e0b]" />
              {tr('Надіслати цю конфігурацію інженеру на перевірку', 'Отправить эту конфигурацию инженеру на проверку')}
            </Button>
          </Card>
        </div>
      </div>
    </div>
  );
}
