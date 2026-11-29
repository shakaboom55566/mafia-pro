/* Argus GMM — the catalogue: fields, topics, kinds of people, moods, styles, audience archetypes.
   Left out on purpose: politics, religion, illness, sexuality — a profile of interest in those is a profile of a person's most
   private sides, and no marketing tool should be building it from a face.
   A topic line: id|field|название|запрос для русской Википедии|query for Wikimedia Commons|mood|who|демо-предложение 1;демо-предложение 2
   The offers are examples for the test (what could be sold to a person interested in the topic), not real goods. */

export const DOMAINS = [
  ['tech', 'Технологии'], ['science', 'Наука'], ['space', 'Космос'], ['nature', 'Природа'], ['animals', 'Животные'],
  ['travel', 'Путешествия'], ['food', 'Еда и напитки'], ['sport', 'Спорт'], ['body', 'Тело и движение'], ['style', 'Мода и красота'],
  ['home', 'Дом и уют'], ['art', 'Искусство'], ['music', 'Музыка и сцена'], ['auto', 'Машины и скорость'], ['money', 'Деньги и дело'],
  ['people', 'Люди'], ['life', 'Жизнь вокруг'], ['games', 'Игры и хобби'], ['history', 'История и культура'], ['kids', 'Семья и дети'],
  ['learn', 'Учёба и знания'], ['bonds', 'Отношения и чувства'], ['humor', 'Юмор и карнавал'],
].map(([id, ru]) => ({ id, ru }));

export const WHO = { masters: 'мастера и ремесло', athletes: 'спортсмены', artists: 'артисты и сцена', minds: 'учёные и инженеры', family: 'семьи и дети', travellers: 'путешественники', makers: 'предприниматели', style: 'люди стиля', everyday: 'обычная жизнь', crowd: 'толпа и праздник' };
export const MOOD = { calm: 'спокойное', energy: 'энергичное', luxe: 'роскошное', cozy: 'уютное', wild: 'дикое', tech: 'технологичное', retro: 'ретро', fun: 'весёлое', deep: 'вдумчивое', epic: 'масштабное', dark: 'ночное, тёмное', bright: 'яркое, пёстрое' };
export const FORMAT = { article: 'Статья', photo: 'Фото', video: 'Ролик', style: 'Стиль-карта' };
export const HUE = { red: 'красный', orange: 'оранжевый', yellow: 'жёлтый', green: 'зелёный', cyan: 'бирюзовый', blue: 'синий', purple: 'фиолетовый', pink: 'розовый', neutral: 'серый, без цвета' };
export const HUE_DEG = { red: 4, orange: 28, yellow: 50, green: 130, cyan: 178, blue: 218, purple: 272, pink: 328, neutral: 215 };
export const TONE = { dark: 'тёмное', mid: 'средний тон', light: 'светлое' };
export const SAT = { vivid: 'насыщенное', muted: 'приглушённое' };
export const TEMP = { warm: 'тёплое', cool: 'холодное', neutral: 'нейтральное' };
export const STYLE = { minimal: 'Минимализм', neon: 'Неон', pastel: 'Пастель', brutal: 'Брутализм', retro: 'Ретро', luxe: 'Люкс', organic: 'Природный', glitch: 'Глитч', mono: 'Монохром', candy: 'Яркий поп' };
export const STYLE_LINE = { minimal: 'Пусто и точно: одна форма, много воздуха.', neon: 'Свет в темноте: ночной город и вывески.', pastel: 'Мягко и светло: ничего резкого.', brutal: 'Грубо и прямо: чёрное, белое, один удар цвета.', retro: 'Тёплые полосы семидесятых.', luxe: 'Чёрное с золотом: дорого и тихо.', organic: 'Земля, лист, плавные линии.', glitch: 'Сбой сигнала: сдвиги и шум.', mono: 'Один серый во всех оттенках.', candy: 'Громко и пёстро: конфетти.' };

const T = `
smartphone|tech|Смартфоны|смартфон|smartphone|tech||Смартфон с лучшей камерой;Чехол и защита экрана
computer|tech|Компьютеры|персональный компьютер|desktop computer setup|tech||Игровой ноутбук;Механическая клавиатура
robot|tech|Роботы|робот|humanoid robot|tech|minds|Робот-пылесос;Набор для сборки робота
ai|tech|Искусственный интеллект|искусственный интеллект|artificial intelligence|deep|minds|Курс по нейросетям;Подписка на ИИ-помощника
drone|tech|Дроны|беспилотный летательный аппарат квадрокоптер|quadcopter drone flying|tech||Квадрокоптер с камерой;Курс аэросъёмки
vr|tech|Виртуальная реальность|виртуальная реальность шлем|virtual reality headset|tech||VR-шлем;Абонемент в VR-клуб
smarthome|tech|Умный дом|умный дом|smart home device|tech||Умная колонка;Набор умных ламп
wearable|tech|Умные часы|умные часы|smartwatch|tech||Умные часы;Фитнес-браслет
printer3d|tech|3D-печать|3D-принтер|3D printer printing|tech|masters|3D-принтер для дома;Набор пластика
code|tech|Программирование|программирование|computer programming code|deep|minds|Курс программирования;Второй монитор
physics|science|Физика|физический эксперимент|physics experiment|deep|minds|Набор опытов по физике;Научно-популярная книга
chemistry|science|Химия|химическая реакция|chemistry laboratory|deep|minds|Набор юного химика;Музей науки: билет
microworld|science|Микромир|микроскоп|microscope microscopic|deep|minds|Домашний микроскоп;Набор препаратов
dinosaur|science|Динозавры|динозавры|dinosaur skeleton|epic||Поездка в палеонтологический музей;Модель скелета
deepsea|science|Глубины океана|глубоководные животные|deep sea creature|dark||Документальный сериал об океане;Океанариум: билет
volcano|science|Вулканы|вулкан извержение|volcano eruption|epic||Тур к вулканам;Книга о стихиях
fractal|science|Математика и фракталы|фрактал|fractal|deep|minds|Курс «Красота математики»;Постер с фракталом
dna|science|Генетика|ДНК|DNA|deep|minds|Генетический тест происхождения;Курс биологии
storm|science|Погода и стихии|гроза молния|lightning storm|epic||Домашняя метеостанция;Тур «Охота за грозой»
planets|space|Планеты|планеты Солнечной системы|planet solar system|epic||Телескоп для начинающих;Ночник-планета
galaxy|space|Галактики и туманности|туманность галактика|nebula galaxy|epic||Постер с туманностью;Планетарий: билет
rocket|space|Ракеты и запуски|ракета-носитель запуск|rocket launch|epic|minds|Модель ракеты;Тур на космодром
astronaut|space|Космонавты|космонавт в открытом космосе|astronaut spacewalk|epic|minds|Книга космонавта;Центр подготовки: экскурсия
moon|space|Луна|Луна|Moon surface|calm||Лунный светильник;Карта Луны
mars|space|Марс|Марс марсоход|Mars rover|epic||Набор «Собери марсоход»;Книга о Марсе
telescope|space|Телескопы и обсерватории|обсерватория телескоп|observatory telescope|deep|minds|Телескоп;Астротур в горы
mountains|nature|Горы|горы вершина|mountain peak|epic||Трекинг-тур;Треккинговые ботинки
forest|nature|Лес|лес|forest|calm||Палатка;Термос
waterfall|nature|Водопады|водопад|waterfall|calm||Тур к водопадам;Непромокаемая куртка
desert|nature|Пустыни|пустыня барханы|desert dunes|calm||Тур в пустыню;Солнцезащитные очки
aurora|nature|Северное сияние|полярное сияние|aurora borealis|epic||Тур за северным сиянием;Тёплая парка
ocean|nature|Океан и волны|океан волна|ocean wave|wild||Отпуск у океана;Доска для сёрфинга
flowers|nature|Цветы|цветы|flowers bloom|bright||Подписка на букеты;Семена для сада
autumn|nature|Осень|осень листопад|autumn leaves|cozy||Плед;Фотопрогулка
glacier|nature|Ледники и лёд|ледник|glacier ice|calm||Круиз к ледникам;Термобельё
sunset|nature|Закаты|закат солнца|sunset sky|calm||Фотокурс «Пейзаж»;Гамак
cats|animals|Кошки|кошка|cat|cozy||Домик-когтеточка;Корм премиум
dogs|animals|Собаки|собака|dog|fun||Шлейка и поводок;Курс дрессировки
horses|animals|Лошади|лошадь|horse running|wild||Конная прогулка;Школа верховой езды
birds|animals|Птицы|птицы|bird|calm||Бинокль;Кормушка для птиц
bigcats|animals|Большие кошки|тигр лев леопард|tiger lion|wild||Сафари-тур;Фотоальбом о дикой природе
reef|animals|Подводный мир|коралловый риф|coral reef fish|calm||Курс дайвинга;Маска с трубкой
butterflies|animals|Бабочки и насекомые|бабочка|butterfly|bright||Макро-объектив;Ферма бабочек: билет
panda|animals|Панды и медведи|большая панда медведь|giant panda|fun||Зоопарк: билет;Мягкая игрушка
whales|animals|Киты и дельфины|кит дельфин|whale dolphin|epic||Морская прогулка к китам;Документальный фильм
farm|animals|Ферма|сельскохозяйственные животные ферма|farm animals|cozy|everyday|Агротур на ферму;Фермерские продукты
europe|travel|Города Европы|Париж Прага Рим|european old town street|retro|travellers|Авиабилеты в Европу;Путеводитель
japan|travel|Япония|Япония Киото|Japan Kyoto|calm|travellers|Тур в Японию;Курс японского
islands|travel|Тропические острова|тропический остров пляж|tropical island beach|calm|travellers|Отпуск на островах;Купальник и очки
roadtrip|travel|Путешествие на машине|автомобильное путешествие|road trip highway|wild|travellers|Аренда кемпера;Автохолодильник
camping|travel|Походы и палатки|туристический поход палатка|camping tent|wild|travellers|Палатка;Спальный мешок
megacity|travel|Мегаполисы ночью|небоскрёбы ночной город|city skyline night|energy||Тур в мегаполис;Обзорная площадка: билет
bazaar|travel|Рынки и базары|восточный базар рынок|bazaar market|bright|crowd|Гастротур;Специи
italy|travel|Италия|Италия Венеция Тоскана|Italy Tuscany Venice|cozy|travellers|Тур в Италию;Курс итальянской кухни
safari|travel|Сафари|сафари Африка саванна|safari savanna|wild|travellers|Сафари-тур;Бинокль
trains|travel|Поезда и вокзалы|железная дорога поезд|train railway|retro|travellers|Билет на панорамный поезд;Модель железной дороги
coffee|food|Кофе|кофе напиток|coffee cup barista|cozy|masters|Кофемашина для дома;Набор зёрен на пробу
bread|food|Хлеб и выпечка|хлеб выпечка|bread bakery|cozy|masters|Хлебопечка;Курс пекаря
sushi|food|Суши и Азия|суши японская кухня|sushi|calm|masters|Набор для суши;Ужин в японском ресторане
streetfood|food|Уличная еда|уличная еда|street food|bright|crowd|Гастротур по городу;Гриль-сэндвичница
dessert|food|Десерты и шоколад|шоколад торт десерт|chocolate cake dessert|luxe||Набор шоколада;Курс кондитера
bbq|food|Гриль и мясо|барбекю гриль|barbecue grill|energy||Гриль;Набор специй для мяса
wine|food|Вино|вино виноградник|wine vineyard|luxe||Винная подписка;Тур по винодельням
veggies|food|Овощи и рынок|овощи фрукты|vegetables fruits market|bright||Доставка фермерских овощей;Блендер
pizza|food|Пицца и паста|пицца паста|pizza pasta|fun||Печь для пиццы;Доставка пиццы
cocktail|food|Коктейли|коктейль бар|cocktail bar|luxe|masters|Набор бармена;Курс миксологии
tea|food|Чай|чай чайная церемония|tea ceremony|calm||Набор редких чаёв;Чайник и пиалы
football|sport|Футбол|футбол|football soccer match|energy|athletes|Билеты на матч;Футбольная форма
basketball|sport|Баскетбол|баскетбол|basketball game|energy|athletes|Баскетбольный мяч;Кроссовки
boxing|sport|Бокс и единоборства|бокс единоборства|boxing fight|energy|athletes|Абонемент в зал бокса;Перчатки
surfing|sport|Сёрфинг|сёрфинг|surfing wave|wild|athletes|Сёрф-лагерь;Гидрокостюм
snowboard|sport|Лыжи и сноуборд|сноуборд горные лыжи|snowboarding skiing|wild|athletes|Ски-пасс;Сноуборд
climbing|sport|Скалолазание|скалолазание|rock climbing|wild|athletes|Скалодром: абонемент;Скальные туфли
running|sport|Бег|марафон бег|marathon running|energy|athletes|Беговые кроссовки;Слот на забег
cycling|sport|Велоспорт|велосипед велоспорт|cycling race|energy|athletes|Шоссейный велосипед;Велошлем
skate|sport|Скейт и трюки|скейтбординг|skateboarding trick|fun|athletes|Скейтборд;Защита
swimming|sport|Плавание|плавание|swimming pool swimmer|calm|athletes|Абонемент в бассейн;Очки для плавания
tennis|sport|Теннис|теннис|tennis player|energy|athletes|Ракетка;Корт: аренда
parkour|sport|Экстрим|паркур экстремальный спорт|extreme sport parkour|wild|athletes|Экшн-камера;Прыжок с парашютом
yoga|body|Йога|йога|yoga pose|calm|everyday|Коврик для йоги;Онлайн-курс йоги
gym|body|Зал и сила|бодибилдинг тренажёрный зал|gym weightlifting|energy|athletes|Абонемент в зал;Гантели
dance|body|Танцы|танец|dance performance|energy|artists|Школа танцев;Билеты на шоу
meditation|body|Медитация|медитация|meditation|calm||Приложение для медитации;Ретрит
spa|body|Баня и спа|баня сауна|sauna spa|cozy||Спа-день;Банный набор
walking|body|Прогулки|пешая прогулка парк|walking in park|calm|everyday|Удобные кроссовки;Шагомер
streetwear|style|Уличная мода|уличная мода|street fashion|energy|style|Худи и джоггеры;Подписка на стилиста
couture|style|Высокая мода|высокая мода показ|fashion show runway|luxe|style|Платье от дизайнера;Билет на показ
sneakers|style|Кроссовки|кроссовки|sneakers|fun|style|Лимитированные кроссовки;Средство для ухода
watches|style|Часы|наручные часы|wristwatch|luxe|style|Механические часы;Ремешок
jewelry|style|Украшения|ювелирные украшения|jewelry|luxe|style|Кольцо;Серьги
makeup|style|Макияж|макияж косметика|makeup cosmetics|bright|style|Палетка теней;Курс макияжа
hair|style|Причёски|причёска|hairstyle|fun|style|Стрижка у топ-мастера;Стайлер
tattoo|style|Татуировки|татуировка|tattoo|dark|masters|Сеанс у тату-мастера;Эскиз на заказ
perfume|style|Парфюм|духи парфюмерия|perfume bottle|luxe||Набор миниатюр ароматов;Парфюм
minimalhome|home|Минимализм в интерьере|минимализм интерьер|minimalist interior|calm||Дизайн-проект квартиры;Система хранения
loft|home|Лофт|лофт интерьер|loft interior|retro||Светильник в стиле лофт;Диван
kitchen|home|Кухня|кухня интерьер|kitchen interior|cozy||Кухонный гарнитур;Набор сковород
garden|home|Сад|сад ландшафтный дизайн|garden|calm|everyday|Садовый инвентарь;Саженцы
woodwork|home|Своими руками|столярное дело|woodworking workshop|cozy|masters|Набор инструментов;Курс столярки
plants|home|Комнатные растения|комнатные растения|houseplants|calm||Растение в кашпо;Подписка на грунт и уход
cabin|home|Дом в лесу|бревенчатый дом хижина|cabin in the woods|cozy||Аренда домика в лесу;Камин
architecture|home|Современная архитектура|современная архитектура здание|modern architecture|tech||Экскурсия по архитектуре;Альбом об архитектуре
bedroom|home|Спальня и уют|спальня|cozy bedroom|cozy||Постельное бельё;Ортопедический матрас
painting|art|Живопись|живопись картина|painting art museum|deep|artists|Набор масляных красок;Музей: абонемент
streetart|art|Стрит-арт|граффити стрит-арт|street art graffiti|energy|artists|Экскурсия по стрит-арту;Набор маркеров
sculpture|art|Скульптура|скульптура|sculpture|deep|artists|Курс лепки;Статуэтка
photo|art|Фотография|фотография фотограф|photographer camera|deep|artists|Фотоаппарат;Курс фотографии
calligraphy|art|Каллиграфия|каллиграфия|calligraphy|calm|masters|Набор для каллиграфии;Мастер-класс
ceramics|art|Керамика|керамика гончар|pottery ceramics|cozy|masters|Гончарный мастер-класс;Посуда ручной работы
cinema|art|Кино|кинематограф съёмки фильма|film set cinema|deep|artists|Подписка на онлайн-кинотеатр;Проектор
gothic|art|Соборы и готика|готический собор|gothic cathedral|epic||Тур по соборам Европы;Альбом об архитектуре
design|art|Графический дизайн|плакат графический дизайн|graphic design poster|tech|artists|Курс дизайна;Графический планшет
guitar|music|Гитара|гитара|guitar player|energy|artists|Электрогитара;Уроки гитары
piano|music|Фортепиано|фортепиано|piano|calm|artists|Цифровое пианино;Билеты на концерт
dj|music|Электронная музыка|диджей электронная музыка|DJ electronic music|energy|artists|DJ-контроллер;Билет на рейв
rock|music|Рок-концерты|рок-концерт|rock concert|energy|crowd|Билеты на концерт;Наушники
orchestra|music|Оркестр|симфонический оркестр|symphony orchestra|epic|artists|Абонемент в филармонию;Hi-Fi колонки
vinyl|music|Винил|грампластинка|vinyl record|retro||Проигрыватель винила;Пластинки
jazz|music|Джаз|джаз|jazz musician|cozy|artists|Вечер в джаз-клубе;Саксофон
ballet|music|Балет и театр|балет|ballet dancer|luxe|artists|Билеты в театр;Балетная студия
festival|music|Фестивали|музыкальный фестиваль|music festival crowd|fun|crowd|Билет на фестиваль;Палатка
sportscar|auto|Спорткары|спортивный автомобиль суперкар|sports car|luxe||Тест-драйв спорткара;Модель автомобиля
classiccar|auto|Ретро-автомобили|ретро автомобиль|classic car|retro||Выставка ретро-авто: билет;Сборная модель
moto|auto|Мотоциклы|мотоцикл|motorcycle|wild||Мотошкола;Шлем
offroad|auto|Внедорожники|внедорожник бездорожье|off-road vehicle|wild||Джип-тур;Шины для бездорожья
f1|auto|Гонки|Формула-1|Formula One race|energy|athletes|Билеты на Гран-при;Картинг
yacht|auto|Яхты|яхта парусник|sailing yacht|luxe|travellers|Аренда яхты;Яхтенная школа
aviation|auto|Авиация|самолёт авиация|airplane aircraft|epic||Полёт на лёгком самолёте;Авиасимулятор
electric|auto|Электромобили|электромобиль|electric car charging|tech||Тест-драйв электромобиля;Зарядная станция
truck|auto|Большая техника|карьерный самосвал экскаватор|excavator dump truck|epic|masters|Экскурсия на карьер;Радиоуправляемый экскаватор
startup|money|Стартапы и офис|стартап|startup office team|energy|makers|Курс по запуску бизнеса;Коворкинг
stocks|money|Биржа и инвестиции|фондовая биржа|stock exchange|tech|makers|Курс инвестора;Брокерский счёт
realestate|money|Недвижимость|небоскрёб жилой комплекс|apartment building real estate|luxe||Квартира в новостройке;Ипотечный консультант
luxury|money|Роскошная жизнь|роскошь|luxury villa|luxe|style|Отдых на вилле;Премиум-карта
shop|money|Магазины и витрины|магазин витрина|shop window store|bright|everyday|Подарочная карта;Кэшбэк-сервис
craftbiz|money|Своё дело|ремесленник мастерская|artisan workshop small business|cozy|masters|Курс «Ремесло в бизнес»;Онлайн-витрина
gold|money|Золото и монеты|золото слиток монета|gold coins bars|luxe||Инвестиционная монета;Сейф
career|money|Карьера и выступления|публичное выступление конференция|conference speaker|energy|makers|Курс ораторского мастерства;Билет на конференцию
portrait|people|Портреты|портрет|people faces portrait photograph person|deep|everyday|Фотосессия;Портрет на заказ
craftsman|people|Люди за работой|ремесленник|artisan at work handicraft workshop|cozy|masters|Мастер-класс у ремесленника;Изделие ручной работы
elders|people|Лица и возраст|пожилые люди|elderly people portrait|deep|everyday|Семейная фотокнига;Запись семейной истории
streetlife|people|Уличная жизнь|уличная фотография|street photography people|energy|everyday|Городской фототур;Компактная камера
wedding|people|Свадьбы|свадьба|wedding ceremony|bright|family|Свадебный фотограф;Кольца
farmers|people|Люди земли|фермер крестьянин|farmer working in field|calm|masters|Фермерская корзина;Агротур
scientists|people|Учёные|учёный лаборатория|scientist in laboratory|deep|minds|Научный лекторий;Подписка на журнал
performers|people|Артисты|уличный артист цирк|circus street performer|fun|artists|Билеты в цирк;Мастер-класс жонглирования
cultures|people|Народы мира|традиционный костюм народы|traditional costume festival|bright|crowd|Этнотур;Изделия народных мастеров
doctors|people|Спасатели и врачи|пожарный спасатель|firefighter rescue|epic|everyday|Курс первой помощи;Аптечка
citylife|life|Жизнь города|городская улица|city street life|energy|everyday|Городской самокат;Экскурсия
village|life|Жизнь в деревне|деревня сельская местность|village countryside|calm|everyday|Дом в деревне на выходные;Фермерские продукты
rain|life|Дождь и окно|дождь|rain on window|cozy||Зонт;Плед и свеча
holidays|life|Праздники|новый год праздник фейерверк|fireworks celebration|fun|crowd|Гирлянды;Подарочный набор
friends|life|Друзья и компании|вечеринка|friends party|fun|crowd|Настольная игра для компании;Аренда лофта
homecooking|life|Готовим дома|приготовление пищи домашняя кухня|home cooking|cozy|family|Набор продуктов с рецептом;Мультиварка
metro|life|Метро и дорога|метрополитен|subway station|tech|everyday|Наушники с шумоподавлением;Проездной
picnic|life|Пикник и дача|пикник|picnic|cozy|family|Набор для пикника;Мангал
winter|life|Зима|зима снег|winter snow|calm||Пуховик;Санки
night|life|Ночная жизнь|ночной клуб|nightclub|dark|crowd|Билет в клуб;Такси-сертификат
chess|games|Шахматы|шахматы|chess|deep|minds|Шахматный набор;Курс шахмат
boardgames|games|Настольные игры|настольная игра|board game|fun|family|Настольная игра;Антикафе: вечер
mafia|games|Мафия|Мафия игра|card game players table|dark|crowd|Карты для «Мафии»;Вечер игры в клубе
videogames|games|Видеоигры|компьютерная игра|video game gaming|energy||Игровая приставка;Подписка на игры
cards|games|Карты и покер|покер|poker cards|dark||Покерный набор;Турнир
puzzle|games|Головоломки|кубик Рубика головоломка|Rubik cube puzzle|deep||Набор головоломок;Пазл на 2000 деталей
lego|games|Конструкторы|Lego конструктор|Lego|fun|family|Большой конструктор;Полка-витрина
fishing|games|Рыбалка|рыбалка|fishing|calm|everyday|Спиннинг;Рыболовный тур
arcade|games|Ретро-игры|аркадный автомат|arcade game|retro||Ретро-консоль;Музей игровых автоматов
knitting|games|Рукоделие|вязание вышивка|knitting embroidery|cozy|masters|Набор для вязания;Мастер-класс
egypt|history|Древний Египет|Древний Египет пирамиды|ancient Egypt pyramid|epic||Тур в Египет;Книга о фараонах
rome|history|Древний Рим|Древний Рим Колизей|ancient Rome Colosseum|epic||Тур в Рим;Исторический подкаст
castles|history|Замки и рыцари|замок рыцарь|medieval castle knight|epic||Тур по замкам;Исторический фестиваль
vikings|history|Викинги|викинги драккар|viking ship|wild||Музей кораблей викингов;Настольная игра
samurai|history|Самураи|самурай|samurai armor|dark||Выставка оружия;Курс кэндо
maps|history|Старые карты|старинная карта|old map|retro||Репродукция старинной карты;Глобус
museum|history|Музеи|музей экспонат|museum exhibition|deep||Музейная карта на год;Аудиогид
archaeology|history|Археология|археология раскопки|archaeology excavation|deep|minds|Археологический тур;Набор «Раскопки»
oldphoto|history|Старые фотографии|старая фотография XIX век|vintage photograph 1900s|retro|everyday|Оцифровка семейного архива;Рамки
temples|history|Храмы мира|буддийский храм|temple|calm||Тур по храмам Азии;Благовония
toys|kids|Игрушки|игрушка|toys|fun|family|Развивающая игрушка;Подписка на игрушки
playground|kids|Детские площадки|детская площадка|playground children|fun|family|Игровой комплекс;Самокат
baby|kids|Малыши|младенец|baby|cozy|family|Коляска;Фотосессия новорождённого
school|kids|Школа|школа класс урок|school classroom|bright|family|Рюкзак;Онлайн-репетитор
familywalk|kids|Семья вместе|семья|family together|cozy|family|Семейный абонемент в парк;Фотокнига
books|kids|Книги и сказки|детская литература иллюстрация|children book illustration|cozy|family|Набор детских книг;Подписка на аудиосказки
kidscraft|kids|Творчество с детьми|детский рисунок|children drawing art|bright|family|Набор для творчества;Студия рисования
cartoons|kids|Мультфильмы|мультипликация|animation cartoon|fun|family|Подписка на мультфильмы;Набор для анимации
library|learn|Библиотеки|библиотека читальный зал|library reading room|calm||Электронная библиотека: подписка;Книжный стеллаж
university|learn|Университеты|университет кампус|university campus|deep|minds|Онлайн-курс университета;День открытых дверей
languages|learn|Языки и письменность|письменность алфавит|alphabet writing system script|deep||Курс иностранного языка;Разговорный клуб
reading|learn|Книги и чтение|книга чтение|reading book person|cozy|everyday|Электронная книга;Подписка на аудиокниги
students|learn|Студенты и лекции|лекция студенты аудитория|students lecture hall|energy|minds|Профориентация;Курс «Учись учиться»
inventions|learn|Изобретения|изобретение изобретатель|invention patent machine|tech|minds|Набор «Юный изобретатель»;Музей техники: билет
couples|bonds|Пары и любовь|романтическая любовь пара|couple in love|cozy|everyday|Ужин на двоих;Фотосессия для пары
friendship|bonds|Дружба|дружба друзья|friends together friendship|fun|everyday|Квест для компании;Поездка с друзьями
hugs|bonds|Объятия и эмоции|объятие эмоция радость|people hugging joy|bright|everyday|Открытки ручной работы;Курс эмоционального интеллекта
generations|bonds|Поколения|бабушка дедушка внуки|grandmother grandchildren|cozy|family|Семейный альбом;Родословная на заказ
teamwork|bonds|Команда|команда сотрудничество|teamwork team people|energy|makers|Тимбилдинг;Тренинг для команды
farewell|bonds|Встречи и расставания|вокзал встреча прощание|reunion farewell station people|deep|everyday|Билеты к близким;Видеозвонки: тариф
standup|humor|Комедия и стендап|стендап комедия юморист|stand-up comedy comedian|fun|artists|Билеты на стендап;Подписка на юмористические шоу
clowns|humor|Клоуны|клоун|clown|fun|artists|Цирк: билет;Детский праздник с аниматором
caricature|humor|Карикатура|карикатура шарж|caricature cartoon drawing|fun|artists|Шарж на заказ;Сборник карикатур
carnival|humor|Карнавал|карнавал шествие|carnival parade costume|bright|crowd|Тур на карнавал;Карнавальный костюм
masks|humor|Маски и костюмы|маскарад маска костюм|masquerade mask costume party|bright|crowd|Костюм на вечеринку;Грим и маски
funnypets|humor|Смешные животные|забавные животные|funny animal face|fun||Игрушка для питомца;Фотокнига о питомце
`;

export const TOPICS = T.trim().split('\n').map(l => { const [id, domain, ru, q, en, mood, who, offers] = l.split('|'); return { id, domain, ru, q, en, mood, who: who || null, offers: (offers || '').split(';').filter(Boolean) }; });

/* audience archetypes: which fields make each of them */
export const ARCHETYPES = [
  { id: 'explorer', ru: 'Исследователь', about: 'хочет понять, как устроен мир', domains: { science: 1, space: 1, history: 0.7, learn: 0.6, tech: 0.5, nature: 0.3 } },
  { id: 'aesthete', ru: 'Эстет', about: 'выбирает глазами: стиль, форма, цвет', domains: { style: 1, art: 1, home: 0.7, music: 0.4 } },
  { id: 'adrenaline', ru: 'Охотник за адреналином', about: 'скорость, риск, движение', domains: { sport: 1, auto: 1, travel: 0.4, body: 0.3 } },
  { id: 'homebody', ru: 'Человек дома', about: 'уют, семья, свой угол', domains: { home: 1, kids: 1, food: 0.6, animals: 0.6, life: 0.4 } },
  { id: 'gourmet', ru: 'Гурман', about: 'вкус и удовольствие', domains: { food: 1, travel: 0.4, life: 0.3 } },
  { id: 'techie', ru: 'Технарь', about: 'железо, устройства, как это работает', domains: { tech: 1, auto: 0.5, games: 0.5, science: 0.5, space: 0.4 } },
  { id: 'nomad', ru: 'Путешественник', about: 'новые места и дороги', domains: { travel: 1, nature: 0.7, history: 0.3 } },
  { id: 'naturalist', ru: 'Натуралист', about: 'животные и живая природа', domains: { animals: 1, nature: 0.8, science: 0.2 } },
  { id: 'achiever', ru: 'Достигатор', about: 'результат, статус, рост', domains: { money: 1, body: 0.5, tech: 0.4, sport: 0.3, style: 0.3 } },
  { id: 'social', ru: 'Человек о людях', about: 'лица, истории, общение', domains: { people: 1, bonds: 1, life: 0.8, kids: 0.3 } },
  { id: 'joker', ru: 'Весельчак', about: 'смех, праздник, игра', domains: { humor: 1, games: 0.4, music: 0.3, life: 0.2 } },
  { id: 'player', ru: 'Игрок', about: 'азарт, задачи, соревнование', domains: { games: 1, sport: 0.3, tech: 0.3 } },
  { id: 'balance', ru: 'Искатель баланса', about: 'тело, спокойствие, природа', domains: { body: 1, nature: 0.6, food: 0.3, animals: 0.3 } },
  { id: 'culture', ru: 'Человек культуры', about: 'сцена, история, смыслы', domains: { history: 1, art: 0.8, music: 0.8 } },
];

const byId = Object.fromEntries(TOPICS.map(t => [t.id, t])), dById = Object.fromEntries(DOMAINS.map(d => [d.id, d]));
/* key of the field a topic key belongs to: "topic:coffee" → "domain:food" */
export const fieldOfTopic = key => { const t = byId[key.slice(6)]; return t ? `domain:${t.domain}` : null; };
const MAPS = { format: FORMAT, who: WHO, mood: MOOD, hue: HUE, tone: TONE, sat: SAT, temp: TEMP, style: STYLE, people: { yes: 'лицо есть', no: 'лица нет' } };
/* «Люди» — what kind of people the topic is about (by occupation). «Лицо в кадре» — whether the picture itself shows a face
   (read from the picture by the camera's model, so this key exists only while the camera is on). */
export const FACET = { topic: 'Тема', domain: 'Область', format: 'Формат', who: 'Люди', people: 'Лицо в кадре', mood: 'Настроение', hue: 'Цвет', tone: 'Тон', sat: 'Насыщенность', temp: 'Температура', style: 'Стиль' };

export const catalog = {
  topics: TOPICS, domains: DOMAINS, archetypes: ARCHETYPES,
  topic: id => byId[id] || null,
  domain: id => dById[id] || null,
  /* a human name for a key: "topic:coffee" → «Кофе» */
  label(key) { const i = key.indexOf(':'), f = key.slice(0, i), v = key.slice(i + 1); if (f === 'topic') return (byId[v] || {}).ru || v; if (f === 'domain') return (dById[v] || {}).ru || v; return (MAPS[f] || {})[v] || v; },
  /* the keys every material of this topic carries */
  topicKeys: t => [`topic:${t.id}`, `domain:${t.domain}`, `mood:${t.mood}`, ...(t.who ? [`who:${t.who}`] : [])],
};
