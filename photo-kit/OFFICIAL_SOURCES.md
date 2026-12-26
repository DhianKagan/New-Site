# Комплект замены фото (основное оборудование)

Этот комплект фокусируется **только на основном оборудовании**: инверторах (`inverters`), аккумуляторах (`batteries`), солнечных панелях (`panels`) и готовых комплектах (`kits`). Комплектующие (`parts`) исключены по умолчанию (если когда-то понадобятся — добавьте флаг `--include-parts`).

## Что лежит в папке `photo-kit/`

- `manifest.csv` — таблица для Excel / Google Sheets (UTF-8 с BOM, открывается с нормальной кириллицей), отсортированная по приоритету **P1 → P4**, со ссылками на официальные сайты производителей и готовым поисковым запросом.
- `manifest.json` — та же выгрузка в структурированном JSON.
- `REPORT.md` — краткая сводка проблем по приоритетам и брендам.
- `inbox/` — папка, куда нужно складывать скачанные официальные фото.
- `backup/` — автоматические резервные копии заменённых файлов (игнорируется git).

## Официальные источники фото (производители)

### Инверторы и АКБ
| Бренд | Официальный портал загрузок / медиа | Где искать фото |
|---|---|---|
| **Deye** | [deyeinverter.com/download](https://www.deyeinverter.com/download/) | Раздел **Marketing Resources** → чистые PNG/JPG рендеры по моделям |
| **SolaX Power** | [solaxpower.com/downloads.html](https://www.solaxpower.com/downloads.html) | Карточки моделей / документация и промо-материалы |
| **Solis (Ginlong)** | [solisinverters.com](https://www.solisinverters.com/) | **Service and Support → Download** (product images, brochures) |
| **Dyness** | [dyness.com/service/download](https://www.dyness.com/service/download) | Категории Residential / C&I (брошюры и фото моделей) |
| **Felicity Solar** | [doc.felicitysolar.com](https://doc.felicitysolar.com/) | Каталоги, маркетинг-пакеты и фото АКБ/инверторов |
| **Pylontech** | [pylontech.com.cn/service/downloads](https://www.pylontech.com.cn/service/downloads) | Разделы US / Force / C&I |
| **Livoltek** | [livoltek.com/download-center](https://www.livoltek.com/download-center/) | Вкладки **Product Material** и **Marketing Material** |
| **Must Energy** | [mustpower.com](https://www.mustpower.com/) | Фото прямо на страницах моделей |
| **BYD Battery-Box** | [eft-systems.de/en/downloads](https://www.eft-systems.de/en/downloads) | Официальный европейский портал документации BYD |
| **Huawei FusionSolar** | [solar.huawei.com](https://solar.huawei.com/) | Библиотека ресурсов Smart PV |

### Солнечные панели
| Бренд | Официальный портал |
|---|---|
| **Trina Solar** | [trinasolar.com/en-glb/resources/downloads](https://www.trinasolar.com/en-glb/resources/downloads) |
| **Jinko Solar** | [jinkosolar.com/en/site/downloads](https://www.jinkosolar.com/en/site/downloads) |
| **LONGi Solar** | [longi.com/en/downloads](https://www.longi.com/en/downloads/) |
| **JA Solar** | [jasolar.com/html/en/downloads](https://www.jasolar.com/html/en/downloads/) |
| **TW Solar (Tongwei)** | [tongweisolar.com](https://www.tongweisolar.com/) |
| **GCL SI** | [gclsi.com](https://www.gclsi.com/) |
| **Hanersun** | [hanersun.com](https://www.hanersun.com/) |
| **Astronergy** | [astronergy.com](https://www.astronergy.com/) |
| **Ulica Solar** | [ulicasolar.com](https://www.ulicasolar.com/) |
| **ZNSHINE Solar** | [znshinesolar.com](https://www.znshinesolar.com/) |

## Требования к новым фото

- **Размер:** минимум `800–1200 px` по длинной стороне (без водяных знаков чужих магазинов).
- **Формат:** `.png` (лучше с прозрачным фоном), `.jpg` или `.webp`.
- **Имя файла для `photo-kit/inbox/`:** берите из колонки `dropFileName` в `manifest.csv` (это `<product.id>.png`, расширение можно `.png`, `.jpg` или `.webp`). Не называйте файлы по дублирующимся артикулам вроде `50013` / `50015` — скрипт специально пропустит неоднозначные SKU.

## Как применить замену за 4 шага

```bash
# 1. (Опционально) обновить аудит
npm run photos:audit

# 2. Положить скачанные фото в photo-kit/inbox/ и проверить сопоставление без записи
npm run photos:apply -- --dry-run

# 3. Применить замену (бэкап + запись + автогенерация .webp + обновление отчёта)
npm run photos:apply

# 4. Проверить целостность файлов и свежесть .webp
npm run photos:verify
```

## Важный нюанс сайта (почему нельзя просто перезаписать `.png` вручную)

Фронтенд (`src/lib/utils.ts` → `preferWebpAssetUrl`) автоматически подменяет `/assets/products/file.png` и `.jpg` на **`file.png.webp`** / **`file.jpg.webp`**.  
Скрипт `npm run photos:apply` сам пересобирает `.webp`-пару (через `ffmpeg`/`libwebp`), а также обновляет `-sm.webp` миниатюры для карточек из `SmartImage.tsx` и меняет мусорные имена файлов (например, `sample-valetta-armchair-zix-studio.png`) на чистые SEO-имена с обновлением `server/seed/catalog.json`.

## Как выкатить обновлённые фото на Railway

- Закоммитьте обновлённые файлы из `public/assets/products/` (и `server/seed/catalog.json`, если он изменился) и задеплойте на Railway.
- Если в продакшене для отдельных товаров включена раздача из `/uploads/` или S3 Bucket (через CRM → Хранилище), перезапишите эти файлы там или перевыберите их в карточке товара, чтобы старая копия не перекрывала новую.
