/* 31.12.2026: the Christmas skins — names and stories in 5 languages (the pictures: skins/snow-doctor.webp, skins/frost-surgeon.webp) */
{ const X = {
  "snow_doctor": {
    "ru": {
      "name": "Снежный доктор",
      "lore": "В метель скорая не доедет, зато она дойдёт пешком. Говорят, её ладони греют лучше любой печки."
    },
    "uk": {
      "name": "Сніжна лікарка",
      "lore": "У хуртовину швидка не доїде, зате вона дійде пішки. Кажуть, її долоні гріють краще за будь-яку піч."
    },
    "en": {
      "name": "Snow Doctor",
      "lore": "No ambulance gets through a blizzard, but she walks. They say her hands are warmer than any stove."
    },
    "pl": {
      "name": "Śnieżna Doktor",
      "lore": "W zamieci karetka nie dojedzie, ale ona dojdzie pieszo. Podobno jej dłonie grzeją lepiej niż piec."
    },
    "hy": {
      "name": "Ձյունե բժշկուհի",
      "lore": "Բքին շտապօգնությունը տեղ չի հասնի, իսկ նա կհասնի ոտքով։ Ասում են՝ նրա ափերը վառարանից էլ տաք են։"
    }
  },
  "frost_surgeon": {
    "ru": {
      "name": "Морозный хирург",
      "lore": "Шьёт ровно, вопросов не задаёт. Под Рождество берёт с семьи не деньги, а молчание."
    },
    "uk": {
      "name": "Морозна хірургиня",
      "lore": "Шиє рівно, питань не ставить. Під Різдво бере з родини не гроші, а мовчання."
    },
    "en": {
      "name": "Frost Surgeon",
      "lore": "Her stitches are straight and she asks no questions. At Christmas the family pays her in silence."
    },
    "pl": {
      "name": "Mroźna Chirurg",
      "lore": "Szyje równo i nie zadaje pytań. W święta rodzina płaci jej milczeniem."
    },
    "hy": {
      "name": "Սառցե վիրաբույժ",
      "lore": "Կարում է հավասար, հարցեր չի տալիս։ Սուրբ Ծննդին ընտանիքից վերցնում է ոչ թե փող, այլ լռություն։"
    }
  }
};
  Object.keys(X).forEach(id => Object.keys(X[id]).forEach(l => { const p = I18N[l]; p.skins = p.skins || {}; p.skins[id] = X[id][l]; })); }
/* the rarity chip of the Skins tab */
{ const R = { ru: 'Рождество', uk: 'Різдво', en: 'Christmas', pl: 'Święta', hy: 'Սուրբ Ծնունդ' };
  Object.keys(R).forEach(l => { const u = I18N[l].ui; u.skRar = Object.assign({}, u.skRar, { christmas: R[l] }); }); }
/* how to get them: for emeralds through 7 January 2027 */
{ const H = {
  ru: ['Рождественский скин: {n} 💎, только до 7 января включительно.', 'Рождественская продажа закончилась 7 января.'],
  uk: ['Різдвяний скін: {n} 💎, лише до 7 січня включно.', 'Різдвяний продаж закінчився 7 січня.'],
  en: ['Christmas skin: {n} 💎, only through 7 January.', 'The Christmas sale ended on 7 January.'],
  pl: ['Świąteczna skórka: {n} 💎, tylko do 7 stycznia włącznie.', 'Świąteczna sprzedaż zakończyła się 7 stycznia.'],
  hy: ['Սուրբ Ծննդյան սքին․ {n} 💎, միայն մինչև հունվարի 7-ը ներառյալ։', 'Սուրբ Ծննդյան վաճառքն ավարտվել է հունվարի 7-ին։'] };
  Object.keys(H).forEach(l => { I18N[l].ui.xmHow = H[l][0]; I18N[l].ui.xmOver = H[l][1]; }); }
/* the block on top of the Skins tab and the shop */
{ const T = { ru: ['Рождественские скины', 'до 7 января'], uk: ['Різдвяні скіни', 'до 7 січня'], en: ['Christmas skins', 'until 7 January'], pl: ['Świąteczne skórki', 'do 7 stycznia'], hy: ['Սուրբ Ծննդյան սքիններ', 'մինչև հունվարի 7-ը'] };
  Object.keys(T).forEach(l => { I18N[l].ui.xmTitle = T[l][0]; I18N[l].ui.xmTill = T[l][1]; }); }
