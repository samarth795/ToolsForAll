/* ToolsForAll — Batch 4 local "AI-style" text tools.
   No network, no paid APIs, no uploads: lexicon, frequency, trigram and
   extractive statistics only, labelled as such in every tool's UI. */
(function () {
  "use strict";
  var R = window.TFA.register;

  /* ---------------- shared helpers ---------------- */
  var STOP = {};
  ("a an the and or but if then else when while of at by for with about against between into through during before after above below to from up down in out on off over under again further once here there all any both each few more most other some such no nor not only own same so than too very can will just should now i me my we our you your he him his she her hers it its they them their theirs this that these those am is are was were be been being have has had having do does did doing would shall could may might must as also one two first get got make made like well way even back much many per via etc within without upon among along across behind beyond plus except around since until per upon whose whom which who what where why how because although though however therefore thus hence meanwhile instead rather quite often always never ever already still yet almost nearly really actually basically literally simply probably possibly perhaps maybe certainly definitely surely indeed anyway besides moreover furthermore nevertheless nonetheless otherwise instead meanwhile overall finally first second third next last new used using use uses based given known called known part parts way ways thing things something anything nothing everything someone anyone everyone nobody somebody anybody everybody man woman men women day days time times year years people person world life hand hands part place case week weeks company system program question work government number night point home water room mother area money story fact month lot right study book eye job word business issue side kind head house service friend father power hour game line end member law car city community name team minute idea body information back parent face others level office door health person art war history party result change morning reason research girl boy moment air teacher force education").split(" ")
    .forEach(function (w) { STOP[w] = true; });

  function wordsOf(text) {
    var m = String(text || "").toLowerCase().match(/[\p{L}][\p{L}'’-]*/gu);
    return m ? m.map(function (w) { return w.replace(/[’]/g, "'").replace(/^-+|-+$/g, ""); }) : [];
  }
  function sentencesOf(text) {
    var t = String(text || "").replace(/\s+/g, " ").trim();
    if (!t) return [];
    t = t.replace(/\b(Mr|Mrs|Ms|Dr|Prof|Sr|Jr|St|vs|e\.g|i\.e)\./gi, "$1\u0001");
    var parts = t.match(/[^.!?]+[.!?]+["'”’)\]]*|[^.!?]+$/g) || [];
    return parts.map(function (s) { return s.replace(/\u0001/g, ".").trim(); })
      .filter(function (s) { return s.length > 2; });
  }
  function freqOf(words) {
    var f = {};
    words.forEach(function (w) { f[w] = (f[w] || 0) + 1; });
    return f;
  }
  function escRe(s) { return String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }
  function clamp(n, lo, hi) { return Math.max(lo, Math.min(hi, n)); }

  /* ---------------- sentiment-analyzer (lexicon based) ---------------- */
  var POS = {};
  ("good great excellent amazing awesome fantastic wonderful brilliant superb outstanding perfect best better lovely beautiful nice pleasant happy joyful glad pleased delighted thrilled excited cheerful merry jolly sunny radiant glowing vibrant lively energetic enthusiastic passionate loving loved love adore adored cherish favourite favorite enjoy enjoyed enjoying fun funny hilarious entertaining interesting fascinating impressive incredible marvelous marvellous splendid delightful charming sweet cute adorable pretty handsome elegant graceful stylish classy premium quality valuable useful helpful beneficial advantage advantages benefit benefits success successful succeed succeeded winner winning win won victory champion achievement achieve achieved progress improve improved improvement growth grow growing strong strength powerful effective efficient accurate reliable trustworthy honest loyal kind friendly generous caring supportive smart intelligent clever wise creative innovative original unique special exceptional remarkable extraordinary phenomenal sensational spectacular breathtaking stunning gorgeous fabulous terrific tremendous magnificent glorious proud confident brave courageous calm peaceful relaxed relaxing comfortable cosy cozy safe secure healthy fresh clean clear simple easy convenient fast quick smooth seamless affordable reasonable worth worthwhile recommend recommended satisfied satisfaction grateful thankful thanks welcome congratulations congrats bravo applause praise praised compliment compliments respect respected admire admired inspiring inspired inspiration hope hopeful optimistic positive bright shine shining star hero heroes leader leading top finest superior ultimate ideal dream dreamy magical magic miracle blessed blessing fortune fortunate lucky luck happiness joy pleasure delight bliss heaven heavenly paradise gift gifts bonus reward rewards prize prizes honour honor honors award awards medal trophy celebration celebrate celebrated festival party smile smiling laugh laughing laughter hug hugs kiss kisses heart hearts friend friends friendship together unity harmony peace freedom liberty justice fair fairness truth true truthful sincere genuine authentic natural organic pure like liked likes liking prefer preferred approve approved accept accepted agree agreed support supported help helped helping care cared caring share shared sharing give gave giving donate donated volunteer volunteers learn learned learning teach taught teaching knowledge wisdom education skill skills talent talented ability abilities capable competence expert expertise master mastery professional delicious tasty yummy flavourful flavorful nutritious wholesome hearty satisfying refreshing juicy tender crispy creamy rich productive profitable profit profits revenue gain gains earned earn earning savings save saved discount discounts offer offers deal deals bargain value values excitement thrill thrilling adventure adventurous wonderful superb amazing badhiya badiya mast zabardast kamaal dhamaal shandaar shaandar accha acha achha pyaara pyara sundar khoobsurat mazedaar majedaar dhamakedaar lajawab lajawaab bindaas jhakaas solid dhinchak rocking khush khushi mohabbat pyaar pyar dilchasp umda behtareen shaandaar aala darja pasand pasandeeda shukriya dhanyavaad mubarak badhai jeet jeeta safal safalta tarakki unnati himmat hausla ummeed umeed roshan chamak sitara gulab phool mithaas meetha tasty swadisht lazeez").split(" ")
    .forEach(function (w) { POS[w] = 1; });
  var NEG = {};
  ("bad terrible awful horrible dreadful atrocious appalling disgusting revolting repulsive nasty ugly hideous unpleasant painful pain hurt hurts hurting suffer suffering suffered misery miserable sad sadness unhappy depressed depression anxious anxiety worried worry worries fear fears afraid scared frightened terror terrified panic panicked stress stressed stressful tension angry anger furious rage hate hated hates hatred dislike disliked disgust disgusted annoyed annoying irritation irritating frustrated frustration disappointing disappointed disappointment failure fail failed fails failing loser losing lost loss losses problem problems trouble troubles difficult difficulty difficulties tough impossible broken break breaks damage damaged destroy destroyed destruction ruin ruined waste wasted useless worthless pointless meaningless hopeless helpless weak weakness poor poverty dirty filthy mess messy chaos chaotic confusion confused confusing unclear vague wrong error errors mistake mistakes fault faulty defect defective bug bugs crash crashed crashes slow slower slowest delay delayed delays late missing absent lack lacking shortage scarce expensive overpriced costly pricey unaffordable unfair injustice unjust corrupt corruption fraud frauds scam scams cheat cheated cheating liar lies lying dishonest fake false rude insult insulted offensive abuse abusive violent violence attack attacked attacks war wars conflict conflicts fight fighting kill killed death deaths dead die died dying disease diseases sick sickness illness ill unhealthy dangerous danger risk risks risky threat threats harmful harm harmed injury injuries injured accident accidents disaster disasters tragedy tragic sorrow grief crying tears tearful lonely loneliness alone isolated isolation rejected rejection refuse refused refusal denied denial banned ban bans penalty penalties punish punished punishment prison jail crime crimes criminal criminals theft stolen steal stealing robbery murder murders boring bored dull tedious monotonous bland tasteless stale rotten spoiled sour bitter burnt burned overcooked undercooked freezing noisy loud dark darkness gloomy worst worse badly shame shameful shameless pathetic pitiful ridiculous absurd stupid dumb idiot idiotic foolish fool fools crazy insane mad madness weird strange creepy scary spooky haunting nightmare nightmares hell hellish curse cursed doom doomed grave severe critical crisis crises emergency emergencies alarm alarming warning warnings doubt doubts doubtful uncertain uncertainty unsure suspicious guilt guilty blame blamed regret regrets sorry complain complaint complaints criticism criticised criticized negative pessimistic unproductive unprofitable decline declined declining dropped falling decrease decreased shrink shrinking recession inflation unemployment jobless homeless hunger hungry starving thirsty tired exhausted fatigue sleepy sleepless insomnia headache headaches fever fevers flimsy fragile brittle cracked torn ripped leaking leak leaks outdated obsolete clunky cumbersome complicated inconvenient inaccessible unavailable laggy buggy glitch glitches selfish greedy arrogant cruel mean jealous envy envious resentful hostile aggressive toxic lazy careless negligent irresponsible unreliable untrustworthy coward cowardly bakwaas bakwas bekaar bekar ghatiya kharab bura buri faltu wahiyaat wahiyat besharam bewakoof pagal nalayak nikamma chor chori dhokha dhokebaaz jhooth jhootha gussa naraaz naraz dukh dukhi takleef pareshan pareshani musibat sharmnaak ganda gandi badboo badbu nafrat dard rona aansu tanhai akela akeli dar dara hua khatra khatarnak bimari bimaar bimaari thakaan thaka pareshaani mushkil mushkilein asafal asafalta haar haara nuksaan nuksan ghata mehenga mehengi loot loota").split(" ")
    .forEach(function (w) { NEG[w] = 1; });
  /* A few very strong words count double. */
  ("excellent amazing fantastic outstanding perfect superb brilliant incredible phenomenal sensational spectacular breathtaking magnificent glorious wonderful awesome fabulous terrific tremendous zabardast kamaal lajawab behtareen").split(" ")
    .forEach(function (w) { POS[w] = 2; });
  ("terrible awful horrible dreadful atrocious appalling disgusting revolting hate worst bakwaas ghatiya wahiyaat").split(" ")
    .forEach(function (w) { NEG[w] = 2; });

  var NEGATORS = {};
  ("not no never neither nor cannot can't cant won't wont don't dont doesn't doesnt didn't didnt isn't isnt aren't arent wasn't wasnt weren't werent shouldn't shouldnt wouldn't wouldnt couldn't couldnt hardly scarcely nahi nahin mat kabhi").split(" ")
    .forEach(function (w) { NEGATORS[w] = true; });
  var INTENS = {
    very: 1.5, extremely: 2, really: 1.4, so: 1.3, super: 1.6, incredibly: 1.9,
    totally: 1.5, absolutely: 1.8, completely: 1.5, highly: 1.4, truly: 1.4,
    quite: 1.2, pretty: 1.2, especially: 1.4, particularly: 1.3, deeply: 1.5,
    bahut: 1.6, bohot: 1.6, bahot: 1.6, boht: 1.6, khub: 1.5, bada: 1.2,
    slightly: 0.5, somewhat: 0.7, barely: 0.4, mildly: 0.6, fairly: 0.8, thoda: 0.6
  };

  R("sentiment-analyzer", function (root, h) {
    var inp = h.textarea("Type or paste a review, post or message… e.g. The food was very good but the service was not great.", 7);
    inp.value = "This place is absolutely wonderful! The staff were so friendly and helpful, and the food was delicious. Bahut badhiya experience overall — I would definitely recommend it. The only downside was the slow billing, but it was not a big problem.";
    var box = h.resultBox();
    var summary = "";

    function analyse(text) {
      var parts = text.split(/([\p{L}][\p{L}'’-]*)/u);
      var tokens = [], i, w;
      for (i = 1; i < parts.length; i += 2) tokens.push(parts[i].toLowerCase().replace(/[’]/g, "'"));
      var score = 0, posHits = 0, negHits = 0, flips = 0, boosted = 0, ti = -1;
      var html = "";
      for (i = 0; i < parts.length; i++) {
        if (i % 2 === 0) { html += h.esc(parts[i]); continue; }
        ti++;
        w = tokens[ti];
        var base = POS[w] ? POS[w] : (NEG[w] ? -NEG[w] : 0);
        if (!base) { html += h.esc(parts[i]); continue; }
        var mult = 1, negated = false, j;
        for (j = Math.max(0, ti - 3); j < ti; j++) {
          if (NEGATORS[tokens[j]]) negated = true;
          if (INTENS[tokens[j]] && ti - j <= 2) mult = Math.max(mult === 1 ? 0 : mult, INTENS[tokens[j]]);
        }
        if (mult !== 1) boosted++;
        var val = base * mult;
        if (negated) { val = -val; flips++; }
        score += val;
        if (val > 0) posHits++; else negHits++;
        var bg = val > 0 ? "#dcf2e3" : "#fde2e2";
        var fg = val > 0 ? "#166534" : "#991b1b";
        html += "<span style='background:" + bg + ";color:" + fg + ";border-radius:4px;padding:0 3px" +
          (negated ? ";text-decoration:underline dotted" : "") + "' title='" +
          (negated ? "negated — polarity flipped" : (val > 0 ? "positive word" : "negative word")) +
          "'>" + h.esc(parts[i]) + "</span>";
      }
      return {
        score: score, pos: posHits, neg: negHits, flips: flips, boosted: boosted,
        total: tokens.length, html: html
      };
    }

    function upd() {
      var text = inp.value;
      if (!text.trim()) { box.hidden = true; summary = ""; return; }
      var a = analyse(text);
      var label, emoji;
      if (a.pos + a.neg === 0) { label = "Neutral — no sentiment words found"; emoji = "😐"; }
      else if (a.score > 0.5) { label = "Positive"; emoji = "😊"; }
      else if (a.score < -0.5) { label = "Negative"; emoji = "😟"; }
      else { label = "Neutral / mixed"; emoji = "😐"; }
      var pct = Math.round(clamp(50 + 50 * (a.score / (Math.abs(a.score) + 5)), 2, 98));
      var comparative = a.total ? (a.score / a.total) : 0;
      summary = "Sentiment: " + label + " (score " + a.score.toFixed(2) + ", " +
        a.pos + " positive vs " + a.neg + " negative words, " + a.total + " words total). Lexicon-based estimate.";
      var shown = a.html.length > 60000 ? a.html.slice(0, 60000) + "…" : a.html;
      h.show(box,
        "<h3 style='font-size:24px'>" + emoji + " " + h.esc(label) + "</h3>" +
        "<div style='position:relative;height:14px;border-radius:99px;margin:14px 0 6px;background:linear-gradient(90deg,#e05252,#f2c94c 50%,#3da35d)'>" +
        "<div style='position:absolute;top:-4px;left:calc(" + pct + "% - 2px);width:4px;height:22px;border-radius:2px;background:#1a1a2e'></div></div>" +
        "<div style='display:flex;justify-content:space-between' class='hint'><span>Negative</span><span>Neutral</span><span>Positive</span></div>" +
        h.statsRow([
          ["Score", a.score.toFixed(2)],
          ["Per word", comparative.toFixed(3)],
          ["Positive words", a.pos],
          ["Negative words", a.neg],
          ["Total words", h.fmtNum(a.total, 0)]
        ]) +
        h.table(["Detail", "Count"], [
          ["Positive hits (after negation flips)", a.pos],
          ["Negative hits (after negation flips)", a.neg],
          ["Words flipped by negation (not / never / nahi…)", a.flips],
          ["Words boosted by intensifiers (very / extremely / bahut…)", a.boosted],
          ["Words with no sentiment", Math.max(0, a.total - a.pos - a.neg)]
        ]) +
        "<h4 style='margin:16px 0 6px'>Highlighted text</h4>" +
        "<div style='white-space:pre-wrap;line-height:1.75;background:#fff;border:1px solid var(--line);border-radius:10px;padding:14px;max-height:340px;overflow:auto'>" + shown + "</div>" +
        "<p class='hint'>Green = positive, red = negative, dotted underline = flipped by a negator just before it (e.g. “not good”).</p>");
    }
    root.append(
      h.field("Your text", inp),
      h.actions(h.copyBtn(function () {
        if (!summary) throw new Error("Add some text first.");
        return summary;
      }, "Copy summary")),
      box,
      h.note("Lexicon based: this counts words from built-in positive/negative word lists (including common Hinglish words like “badhiya” and “bakwaas”), flips them after negators like “not”, and boosts them after intensifiers like “very” or “bahut”. It runs entirely in your browser — no AI model and nothing is uploaded. Sarcasm, context and slang it does not know can fool it, so treat the score as a rough estimate.")
    );
    inp.addEventListener("input", upd);
    upd();
  });

  /* ---------------- keyword-extractor (frequency / TF) ---------------- */
  R("keyword-extractor", function (root, h) {
    var inp = h.textarea("Paste an article, essay, blog post or notes…", 10);
    inp.value = "Photosynthesis is the process by which green plants make their own food. During photosynthesis, plants use sunlight, water and carbon dioxide to produce glucose and oxygen. Chlorophyll, the green pigment in leaves, captures sunlight for photosynthesis. This process is essential for life on Earth because photosynthesis produces most of the oxygen in the atmosphere. Farmers depend on photosynthesis for crop growth, and forests full of green plants keep the air clean through photosynthesis.";
    var countInp = h.input("number", 20); countInp.min = 1; countInp.max = 100; countInp.step = 1;
    var bigramChk = h.checkbox("Include two-word phrases (bigrams)", true);
    var box = h.resultBox();
    var rows = [], listText = "", csvText = "";

    function upd() {
      var text = inp.value;
      rows = []; listText = ""; csvText = "";
      if (!text.trim()) { box.hidden = true; return; }
      var sents = sentencesOf(text);
      var all = wordsOf(text);
      var uni = {}, bi = {};
      all.forEach(function (w) {
        if (w.length >= 3 && !STOP[w] && !/^\d+$/.test(w)) uni[w] = (uni[w] || 0) + 1;
      });
      if (bigramChk.input.checked) {
        sents.forEach(function (s) {
          var ws = wordsOf(s);
          for (var i = 0; i + 1 < ws.length; i++) {
            var a = ws[i], b = ws[i + 1];
            if (a.length >= 3 && b.length >= 3 && !STOP[a] && !STOP[b]) {
              var k = a + " " + b;
              bi[k] = (bi[k] || 0) + 1;
            }
          }
        });
      }
      var cand = [];
      Object.keys(uni).forEach(function (w) {
        cand.push({ kw: w, type: "Word", count: uni[w], score: uni[w] * (1 + Math.min(w.length, 10) / 50) });
      });
      Object.keys(bi).forEach(function (k) {
        if (bi[k] >= 2 || Object.keys(uni).length < 15) {
          cand.push({ kw: k, type: "Phrase", count: bi[k], score: bi[k] * 1.6 });
        }
      });
      cand.sort(function (x, y) { return y.score - x.score || y.count - x.count || x.kw.localeCompare(y.kw); });
      var n = clamp(Math.floor(+countInp.value) || 20, 1, 100);
      rows = cand.slice(0, n);
      if (!rows.length) {
        h.show(box, "<p class='note'>No keywords found yet — paste a longer paragraph (common words like “the” and “and” are ignored).</p>");
        return;
      }
      listText = rows.map(function (r) { return r.kw; }).join("\n");
      csvText = h.toCsv([["rank", "keyword", "type", "count", "score"]].concat(
        rows.map(function (r, i) { return [i + 1, r.kw, r.type, r.count, r.score.toFixed(2)]; })));
      h.show(box,
        h.statsRow([
          ["Total words", h.fmtNum(all.length, 0)],
          ["Unique keywords", h.fmtNum(Object.keys(uni).length, 0)],
          ["Shown", rows.length]
        ]) +
        h.table(["#", "Keyword", "Type", "Count", "Score"],
          rows.map(function (r, i) { return [i + 1, r.kw, r.type, r.count, r.score.toFixed(2)]; })));
    }
    root.append(
      h.field("Your text", inp),
      h.row(h.field("Number of keywords", countInp), h.field("Options", bigramChk.wrap)),
      h.actions(
        h.copyBtn(function () { if (!listText) throw new Error("Add some text first."); return listText; }, "Copy keyword list"),
        h.copyBtn(function () {
          if (!listText) throw new Error("Add some text first.");
          return rows.map(function (r) { return r.kw; }).join(", ");
        }, "Copy as comma list"),
        h.btn("Download CSV", function () {
          if (!csvText) throw new Error("Add some text first.");
          h.downloadText(csvText, "keywords.csv", "text/csv;charset=utf-8");
        }, "ghost")),
      box,
      h.note("Frequency based (term-frequency ranking): common stop-words are removed, then words are ranked by how often they appear, with a small bonus for longer, more specific words and a 1.6× bonus for repeated two-word phrases. It runs in your browser — nothing is uploaded. It finds what the text repeats, which is not always what the text is about.")
    );
    [inp, countInp, bigramChk.input].forEach(function (e) {
      e.addEventListener("input", upd); e.addEventListener("change", upd);
    });
    upd();
  });

  /* ---------------- language-detector (script + character trigrams) ---------------- */
  var PROFILES = [
    ["English", "The morning sun came up over the small town and people began their day. She walked to the market to buy bread, milk and fresh vegetables for her family. In the evening they sat together in the garden and talked about their work, their school and their plans for the coming week. It is important to learn something new every day, because knowledge helps us understand the world around us. When the weather is good, children play in the park while their parents watch them from a bench under the big tree near the river."],
    ["Hindi (Roman / Hinglish)", "Mera naam Rahul hai aur main ek chhote se sheher mein rehta hoon. Main roz subah jaldi uthta hoon, chai peeta hoon aur phir kaam par jaata hoon. Mujhe apne doston ke saath waqt bitana bahut accha lagta hai. Jab mausam accha hota hai toh hum sab park mein ghumne jaate hain aur wahan baith kar baatein karte hain. Meri maa bahut accha khana banati hain aur unke haath ke khane ki baat hi kuch aur hai. Aap kaise hain, aaj ka din kaisa raha, kuch naya hua kya."],
    ["Marathi (Roman)", "Maza nav Sneha aahe ani mi eka lahan shaharat rahte. Mi roz sakali lavkar uthte, chaha pite ani mag kamala jate. Mala mazya mitransobat vel ghalavayla khup avadte. Jevha havaman changla asta tevha amhi sagle baget firyala jato ani tithe basun gappa marto. Mazi aai khup changla swayampak karte ani tichya hatche jevan khup chhan lagte. Tumhi kase aahat, aajcha divas kasa gela, kahi naveen ghadla ka."],
    ["Spanish", "El sol de la mañana salió sobre el pueblo pequeño y la gente comenzó su día. Ella fue al mercado para comprar pan, leche y verduras frescas para su familia. Por la tarde se sentaron juntos en el jardín y hablaron de su trabajo, de la escuela y de sus planes para la semana que viene. Es importante aprender algo nuevo cada día, porque el conocimiento nos ayuda a comprender el mundo que nos rodea. Cuando hace buen tiempo, los niños juegan en el parque mientras sus padres los miran desde un banco."],
    ["French", "Le soleil du matin se leva sur la petite ville et les gens commencèrent leur journée. Elle alla au marché pour acheter du pain, du lait et des légumes frais pour sa famille. Le soir, ils se sont assis ensemble dans le jardin et ont parlé de leur travail, de leur école et de leurs projets pour la semaine prochaine. Il est important d'apprendre quelque chose de nouveau chaque jour, parce que la connaissance nous aide à comprendre le monde qui nous entoure. Quand il fait beau, les enfants jouent dans le parc."],
    ["German", "Die Morgensonne ging über der kleinen Stadt auf und die Menschen begannen ihren Tag. Sie ging auf den Markt, um Brot, Milch und frisches Gemüse für ihre Familie zu kaufen. Am Abend saßen sie zusammen im Garten und sprachen über ihre Arbeit, ihre Schule und ihre Pläne für die kommende Woche. Es ist wichtig, jeden Tag etwas Neues zu lernen, weil Wissen uns hilft, die Welt um uns herum zu verstehen. Wenn das Wetter gut ist, spielen die Kinder im Park, während ihre Eltern sie von einer Bank aus beobachten."],
    ["Portuguese", "O sol da manhã nasceu sobre a pequena cidade e as pessoas começaram o seu dia. Ela foi ao mercado comprar pão, leite e legumes frescos para a sua família. À noite sentaram-se juntos no jardim e falaram sobre o seu trabalho, a sua escola e os seus planos para a próxima semana. É importante aprender algo novo todos os dias, porque o conhecimento ajuda-nos a compreender o mundo que nos rodeia. Quando o tempo está bom, as crianças brincam no parque enquanto os pais as observam de um banco."],
    ["Italian", "Il sole del mattino sorse sulla piccola città e la gente cominciò la sua giornata. Lei andò al mercato per comprare pane, latte e verdure fresche per la sua famiglia. La sera si sedettero insieme in giardino e parlarono del loro lavoro, della scuola e dei loro progetti per la settimana prossima. È importante imparare qualcosa di nuovo ogni giorno, perché la conoscenza ci aiuta a capire il mondo che ci circonda. Quando il tempo è bello, i bambini giocano nel parco mentre i genitori li guardano da una panchina."],
    ["Dutch", "De ochtendzon kwam op boven het kleine stadje en de mensen begonnen aan hun dag. Zij ging naar de markt om brood, melk en verse groenten voor haar gezin te kopen. In de avond zaten zij samen in de tuin en spraken over hun werk, hun school en hun plannen voor de komende week. Het is belangrijk om elke dag iets nieuws te leren, omdat kennis ons helpt de wereld om ons heen te begrijpen. Als het weer goed is, spelen de kinderen in het park terwijl hun ouders vanaf een bankje naar hen kijken."]
  ];
  function normTri(text) {
    return "  " + String(text || "").toLowerCase()
      .replace(/[^a-zà-öø-ÿā-ſ]/g, " ").replace(/\s+/g, " ").trim() + " ";
  }
  function triCounts(text) {
    var t = normTri(text), c = {}, i, g;
    for (i = 0; i + 3 <= t.length; i++) { g = t.slice(i, i + 3); c[g] = (c[g] || 0) + 1; }
    return c;
  }
  var PROFILE_TRIS = PROFILES.map(function (p) {
    var c = triCounts(p[1]), norm = 0;
    Object.keys(c).forEach(function (k) { norm += c[k] * c[k]; });
    return { name: p[0], counts: c, norm: Math.sqrt(norm) || 1 };
  });

  var SCRIPTS = [
    ["Devanagari", /[ऀ-ॿ]/g],
    ["Bengali", /[ঀ-৿]/g],
    ["Tamil", /[஀-௿]/g],
    ["Telugu", /[ఀ-౿]/g],
    ["Kannada", /[ಀ-೿]/g],
    ["Malayalam", /[ഀ-ൿ]/g],
    ["Gujarati", /[઀-૿]/g],
    ["Gurmukhi (Punjabi)", /[਀-੿]/g],
    ["Arabic script", /[؀-ۿ]/g],
    ["Cyrillic", /[Ѐ-ӿ]/g],
    ["Han (Chinese characters)", /[一-鿿]/g],
    ["Japanese kana", /[぀-ヿ]/g],
    ["Hangul (Korean)", /[가-힯]/g],
    ["Thai", /[฀-๿]/g],
    ["Hebrew", /[֐-׿]/g],
    ["Greek", /[Ͱ-Ͽ]/g],
    ["Latin", /[A-Za-zÀ-ÖØ-öø-ÿĀ-ſ]/g]
  ];

  R("language-detector", function (root, h) {
    var inp = h.textarea("Paste text in any language… longer text (a sentence or more) works much better.", 7);
    inp.value = "The quick brown fox jumps over the lazy dog near the river bank. Every morning the people of the village walk to the market together and talk about the weather, their work and their families.";
    var box = h.resultBox();

    function countMatches(text, re) {
      var m = text.match(re);
      return m ? m.length : 0;
    }
    function scriptResults(text, counts, totalLetters) {
      /* Returns ranked [{name, conf, note}] when a non-Latin script dominates, else null. */
      var sorted = counts.slice().sort(function (a, b) { return b.n - a.n; });
      var top = sorted[0];
      if (!top || top.name === "Latin" || top.n / totalLetters < 0.5) return null;
      var share = top.n / totalLetters;
      var base = Math.round(clamp(share * 100, 55, 98));
      var out = [];
      function push(name, conf, note) { out.push({ name: name, conf: Math.round(clamp(conf, 1, 98)), note: note || "" }); }
      if (top.name === "Devanagari") {
        var hindiCues = countMatches(text, /(है|हैं|और|नहीं|मैं|मेरा|मेरी|क्या|यह|वह|भी|में|का|की|के|से|पर|हो|था|थी|कर|रहा|रही)/g);
        var marathiCues = countMatches(text, /(आहे|आहेत|आणि|नाही|मी|माझा|माझी|काय|हे|ते|पण|मध्ये|चा|ची|चे|पासून|वर|होता|होती|करतो|करते)/g);
        var tot = hindiCues + marathiCues;
        if (tot >= 2 && marathiCues > hindiCues) {
          push("Marathi (Devanagari)", base * (0.6 + 0.4 * marathiCues / tot), "Devanagari script; common-word cues lean Marathi.");
          push("Hindi (Devanagari)", base * 0.4 * hindiCues / tot + 5, "Same script — Hindi and Marathi share Devanagari.");
        } else if (tot >= 2) {
          push("Hindi (Devanagari)", base * (0.6 + 0.4 * hindiCues / tot), "Devanagari script; common-word cues lean Hindi.");
          push("Marathi (Devanagari)", base * 0.4 * marathiCues / tot + 5, "Same script — Hindi and Marathi share Devanagari.");
        } else {
          push("Hindi or Marathi (Devanagari)", base, "Devanagari script detected. Hindi and Marathi share this script; paste a longer sentence so common-word cues can separate them.");
        }
      } else if (top.name === "Arabic script") {
        var urduChars = countMatches(text, /[ٹڈڑےھۂ]/g);
        if (urduChars > 0) {
          push("Urdu (Arabic script)", base, "Urdu-specific letters (ٹ ڈ ڑ ے) found.");
          push("Arabic", Math.max(5, base * 0.25), "Arabic uses the same script family.");
        } else {
          push("Arabic", base, "Arabic script detected.");
          push("Urdu (Arabic script)", Math.max(5, base * 0.25), "Urdu also uses this script; no Urdu-specific letters found.");
        }
      } else if (top.name === "Cyrillic") {
        var ukr = countMatches(text, /[іїєґІЇЄҐ]/g);
        if (ukr > 0) {
          push("Ukrainian (Cyrillic)", base, "Ukrainian-specific letters (і ї є ґ) found.");
          push("Russian (Cyrillic)", Math.max(5, base * 0.3), "Russian also uses Cyrillic.");
        } else {
          push("Russian (Cyrillic)", base, "Cyrillic script detected.");
          push("Ukrainian / Bulgarian (Cyrillic)", Math.max(5, base * 0.3), "These also use Cyrillic; no distinguishing letters found.");
        }
      } else if (top.name === "Japanese kana" || (top.name === "Han (Chinese characters)" &&
          counts.some(function (c) { return c.name === "Japanese kana" && c.n > 0; }))) {
        push("Japanese", base, "Kana characters are unique to Japanese.");
        push("Chinese (Han characters)", Math.max(5, base * 0.3), "Kanji are shared with Chinese Han characters.");
      } else {
        var names = {
          "Bengali": "Bengali", "Tamil": "Tamil", "Telugu": "Telugu", "Kannada": "Kannada",
          "Malayalam": "Malayalam", "Gujarati": "Gujarati", "Gurmukhi (Punjabi)": "Punjabi (Gurmukhi)",
          "Han (Chinese characters)": "Chinese (Han characters)", "Hangul (Korean)": "Korean (Hangul)",
          "Thai": "Thai", "Hebrew": "Hebrew", "Greek": "Greek"
        };
        push(names[top.name] || top.name, base, top.name + " script makes up about " + Math.round(share * 100) + "% of the letters.");
      }
      /* Fill remaining places with other scripts present. */
      sorted.slice(1).forEach(function (c) {
        if (out.length < 3 && c.n > 0 && c.name !== "Latin") {
          push(c.name + " script present", Math.max(2, c.n / totalLetters * 100), "Minority script in mixed text.");
        }
      });
      return out.slice(0, 3);
    }

    function latinResults(text) {
      var c = triCounts(text), norm = 0;
      Object.keys(c).forEach(function (k) { norm += c[k] * c[k]; });
      norm = Math.sqrt(norm) || 1;
      var scored = PROFILE_TRIS.map(function (p) {
        var dot = 0;
        Object.keys(c).forEach(function (k) { if (p.counts[k]) dot += c[k] * p.counts[k]; });
        return { name: p.name, sim: dot / (norm * p.norm) };
      }).sort(function (a, b) { return b.sim - a.sim; });
      var denom = 0;
      scored.forEach(function (s) { denom += Math.pow(s.sim, 6); });
      return scored.slice(0, 3).map(function (s) {
        var note = "";
        if (s.name.indexOf("Hinglish") >= 0) note = "Hindi written in Latin (English) letters, as in everyday chats.";
        if (s.name.indexOf("Marathi (Roman)") >= 0) note = "Marathi written in Latin (English) letters.";
        return {
          name: s.name,
          conf: denom ? Math.round(clamp(Math.pow(s.sim, 6) / denom * 100, 1, 97)) : 1,
          note: note, sim: s.sim
        };
      });
    }

    function upd() {
      var text = inp.value;
      if (!text.trim()) { box.hidden = true; return; }
      var letters = text.match(/\p{L}/gu);
      var totalLetters = letters ? letters.length : 0;
      if (totalLetters < 3) {
        h.show(box, "<p class='note'>Paste a few words of text first — single words are almost impossible to identify reliably.</p>");
        return;
      }
      var counts = SCRIPTS.map(function (s) { return { name: s[0], n: countMatches(text, s[1]) }; });
      var results = scriptResults(text, counts, totalLetters);
      var method = "script detection";
      if (!results) { results = latinResults(text); method = "character-trigram matching"; }
      var best = results[0];
      var warn = "";
      if (totalLetters < 30) warn = "<p class='note'>⚠️ Very short text — the estimate is shaky. A full sentence or two works much better.</p>";
      else if (best.sim != null && best.sim < 0.08) warn = "<p class='note'>⚠️ Weak match — this may be a language outside the built-in profiles, or heavily mixed text.</p>";
      h.show(box,
        "<h3 style='font-size:24px'>🌐 " + h.esc(best.name) + "</h3>" +
        "<p class='note'>Best match by " + h.esc(method) + " · confidence is an estimate, not a guarantee.</p>" +
        warn +
        h.table(["#", "Language", "Confidence (estimate)", "Note"],
          results.map(function (r, i) { return [i + 1, r.name, r.conf + "%", r.note || "—"]; })) +
        h.statsRow([["Letters analysed", h.fmtNum(totalLetters, 0)], ["Method", method]]));
    }
    var samples = [
      ["Try Hinglish", "Aaj mausam bahut accha hai, hum sab dost park mein ghumne ja rahe hain. Tum bhi aa jao, bahut maza aayega aur phir hum chai piyenge."],
      ["Try Hindi script", "आज मौसम बहुत अच्छा है और हम सब दोस्त पार्क में घूमने जा रहे हैं। तुम भी आ जाओ, बहुत मज़ा आएगा।"],
      ["Try Spanish", "Hoy hace muy buen tiempo y todos los amigos vamos a pasear por el parque. Ven con nosotros, será muy divertido y después tomaremos un café juntos en la plaza."]
    ].map(function (s) {
      return h.btn(s[0], function () { inp.value = s[1]; upd(); }, "ghost");
    });
    root.append(
      h.field("Your text", inp),
      h.actions.apply(null, samples),
      box,
      h.note("How it works: non-Latin scripts (Devanagari, Bengali, Tamil, Telugu, Arabic, Cyrillic, Han, Kana, Hangul and more) are recognised directly from their Unicode ranges, with common-word cues to split Hindi from Marathi. Latin-script languages (English, Spanish, French, German, Portuguese, Italian, Dutch, Roman Hindi/Hinglish and Roman Marathi) are matched by character-trigram profiles built into this page. Everything runs in your browser; nothing is uploaded. Short or mixed text can be misread, so confidence is shown as an estimate.")
    );
    inp.addEventListener("input", upd);
    upd();
  });

  /* ---------------- study-notes-maker (extractive) ---------------- */
  R("study-notes-maker", function (root, h) {
    var inp = h.textarea("Paste a chapter, article or lecture notes… Headings on their own lines help structure the notes.", 12);
    inp.value = "Photosynthesis\n\nPhotosynthesis is the process by which green plants make their own food using sunlight, water and carbon dioxide. It takes place mainly in the leaves, inside tiny structures called chloroplasts. Chlorophyll is the green pigment that captures sunlight for photosynthesis.\n\nWhy It Matters\n\nPhotosynthesis produces oxygen, which almost all living things need to breathe. It also forms the base of most food chains, because plants convert sunlight into glucose that animals eat. Forests therefore help keep the air clean and slow down climate change.\n\nFactors Affecting Photosynthesis\n\nThe rate of photosynthesis increases with light intensity up to a point. Carbon dioxide concentration and temperature also affect the rate. Without enough water, the stomata close and photosynthesis slows down.";
    var perSel = h.select([["3", "3 key points per section"], ["5", "5 key points per section"], ["8", "8 key points per section"]], "5");
    var box = h.resultBox();
    var mdText = "", txtText = "";

    function isHeading(line, prevBlank, nextBlank) {
      var t = line.trim();
      if (!t || t.length > 80) return null;
      var md = t.match(/^#{1,6}\s+(.+)$/);
      if (md) return md[1].trim();
      var words = t.split(/\s+/);
      if (words.length > 10) return null;
      var letters = t.replace(/[^A-Za-z]/g, "");
      if (letters.length >= 3 && t === t.toUpperCase() && !/[.!?]$/.test(t)) return t;
      var numbered = t.match(/^(?:\d{1,2}|[IVX]{1,5})[\.\)]\s+([A-Z].*)$/);
      if (numbered && !/\.$/.test(t) && words.length <= 9) return numbered[1].trim();
      if (/:$/.test(t) && /^[A-Z0-9]/.test(t) && words.length <= 8) return t.replace(/:$/, "");
      if (prevBlank && nextBlank && words.length <= 8 && t.length >= 3 &&
          /^[A-Z0-9]/.test(t) && !/[.!?,;]$/.test(t)) return t;
      return null;
    }
    function parseSections(text) {
      var lines = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");
      var sections = [], cur = null;
      lines.forEach(function (line, i) {
        var prevBlank = i === 0 || !lines[i - 1].trim();
        var nextBlank = i === lines.length - 1 || !lines[i + 1].trim();
        var head = isHeading(line, prevBlank, nextBlank);
        if (head) {
          cur = { title: head, body: [] };
          sections.push(cur);
        } else {
          if (!cur) { cur = { title: "Key points", body: [] }; sections.push(cur); }
          cur.body.push(line);
        }
      });
      return sections.filter(function (s) { return s.body.join(" ").trim() || sections.length === 1; });
    }
    function keyTerms(text, limit) {
      var f = freqOf(wordsOf(text).filter(function (w) { return w.length >= 4 && !STOP[w]; }));
      var phrases = {};
      var m = text.match(/\b[A-Z][a-z]+(?:\s+[A-Z][a-z]+)+\b/g) || [];
      m.forEach(function (p) { phrases[p] = (phrases[p] || 0) + 1; });
      var cand = Object.keys(f).map(function (w) {
        return { term: w, count: f[w], score: f[w] * (1 + Math.min(w.length, 12) / 40) };
      });
      Object.keys(phrases).forEach(function (p) {
        cand.push({ term: p, count: phrases[p], score: phrases[p] * 2 + 1 });
      });
      cand.sort(function (a, b) { return b.score - a.score; });
      var out = [], seen = {};
      cand.forEach(function (c) {
        var k = c.term.toLowerCase();
        if (out.length < limit && !seen[k]) { seen[k] = true; out.push(c); }
      });
      return out;
    }

    function upd() {
      var text = inp.value;
      mdText = ""; txtText = "";
      if (!text.trim()) { box.hidden = true; return; }
      var allSents = sentencesOf(text);
      if (allSents.length < 2) {
        h.show(box, "<p class='note'>Paste at least a paragraph or two — extractive notes need several sentences to pick the key ones from.</p>");
        return;
      }
      var freq = freqOf(wordsOf(text).filter(function (w) { return w.length >= 3 && !STOP[w]; }));
      var per = +perSel.value;
      var sections = parseSections(text);
      var totalPoints = 0;
      sections.forEach(function (sec) {
        var body = sec.body.join("\n").trim();
        var sents = sentencesOf(body);
        var scored = sents.map(function (s, idx) {
          var ws = wordsOf(s).filter(function (w) { return !STOP[w]; });
          var score = 0;
          ws.forEach(function (w) { score += Math.log(1 + (freq[w] || 0)); });
          score = score / Math.sqrt(Math.max(1, ws.length));
          if (idx === 0) score += 0.6;
          if (/\d/.test(s)) score += 0.4;
          if (/\b(is|are|means|called|defined as|refers to|known as)\b/i.test(s)) score += 0.3;
          if (ws.length < 4 || ws.length > 45) score -= 0.8;
          return { s: s, idx: idx, score: score };
        });
        var seenS = {};
        sec.points = scored.slice().sort(function (a, b) { return b.score - a.score; })
          .filter(function (x) {
            var k = x.s.toLowerCase();
            if (seenS[k]) return false;
            seenS[k] = true; return true;
          })
          .slice(0, per)
          .sort(function (a, b) { return a.idx - b.idx; })
          .map(function (x) { return x.s; });
        if (!sec.points.length && body) {
          sec.points = body.split("\n").map(function (l) { return l.trim(); })
            .filter(Boolean).slice(0, per);
        }
        totalPoints += sec.points.length;
      });
      sections = sections.filter(function (s) { return s.points.length; });
      var terms = keyTerms(text, 12);
      var origWords = wordsOf(text).length;
      var notesWords = sections.reduce(function (n, s) {
        return n + wordsOf(s.title + " " + s.points.join(" ")).length;
      }, 0);
      var shorter = origWords ? Math.max(0, Math.round((1 - notesWords / origWords) * 100)) : 0;

      var md = ["# Study Notes", ""];
      var txt = ["STUDY NOTES", ""];
      sections.forEach(function (sec) {
        md.push("## " + sec.title, "");
        txt.push(sec.title.toUpperCase(), "");
        sec.points.forEach(function (p) { md.push("- " + p); txt.push("• " + p); });
        md.push(""); txt.push("");
      });
      if (terms.length) {
        md.push("## Key terms", "", terms.map(function (t) { return t.term; }).join(", "), "");
        txt.push("KEY TERMS", "", terms.map(function (t) { return t.term; }).join(", "), "");
      }
      mdText = md.join("\n");
      txtText = txt.join("\n");

      var html = h.statsRow([
        ["Sections", sections.length],
        ["Key points", totalPoints],
        ["Key terms", terms.length],
        ["Original words", h.fmtNum(origWords, 0)],
        ["Shorter by", shorter + "%"]
      ]);
      sections.forEach(function (sec) {
        html += "<h4 style='margin:16px 0 6px'>" + h.esc(sec.title) + "</h4><ul style='margin:0;padding-left:22px'>" +
          sec.points.map(function (p) { return "<li style='margin-bottom:6px'>" + h.esc(p) + "</li>"; }).join("") + "</ul>";
      });
      if (terms.length) {
        html += "<h4 style='margin:16px 0 6px'>Key terms</h4><p>" +
          terms.map(function (t) {
            return "<span style='display:inline-block;background:#fff;border:1px solid var(--line);border-radius:99px;padding:3px 11px;margin:0 6px 8px 0'>" +
              h.esc(t.term) + " <span class='hint'>×" + t.count + "</span></span>";
          }).join("") + "</p>";
      }
      h.show(box, html);
    }
    root.append(
      h.field("Your text / chapter", inp),
      h.row(h.field("Detail level", perSel)),
      h.actions(
        h.copyBtn(function () { if (!mdText) throw new Error("Add some text first."); return mdText; }, "Copy notes"),
        h.btn("Download .md", function () {
          if (!mdText) throw new Error("Add some text first.");
          h.downloadText(mdText, "study-notes.md", "text/markdown;charset=utf-8");
        }, "ghost"),
        h.btn("Download .txt", function () {
          if (!txtText) throw new Error("Add some text first.");
          h.downloadText(txtText, "study-notes.txt");
        }, "ghost")),
      box,
      h.note("Extractive, not AI: headings are detected from short/numbered/ALL-CAPS lines, and key sentences are picked by term-frequency scoring — every bullet is a sentence copied from your own text, so nothing is invented, but nothing is reworded either. It all runs in your browser. Always skim the notes against the original before an exam.")
    );
    inp.addEventListener("input", upd);
    perSel.addEventListener("change", upd);
    upd();
  });

  /* ---------------- quiz-generator (fill in the blank, extractive) ---------------- */
  R("quiz-generator", function (root, h) {
    var inp = h.textarea("Paste a chapter, article or notes to turn into a quiz…", 11);
    inp.value = "Photosynthesis is the process by which green plants make their own food. It takes place in the leaves, inside structures called chloroplasts. The green pigment chlorophyll captures sunlight for the plant. During photosynthesis, plants absorb carbon dioxide from the air and water from the soil. They use sunlight to convert these into glucose, which stores energy for growth. Oxygen is released as a by-product of photosynthesis. The rate of photosynthesis depends on light intensity, temperature and carbon dioxide concentration. Without photosynthesis, almost all life on Earth would run out of food and oxygen. Farmers rely on photosynthesis for healthy crop growth in their fields. Forests help control climate change because trees absorb carbon dioxide through photosynthesis.";
    var countInp = h.input("number", 10); countInp.min = 1; countInp.max = 30; countInp.step = 1;
    var box = h.resultBox(), ansBox = h.resultBox();
    var questions = [], candidateCount = 0, sentenceCount = 0;

    function candidates(text) {
      var map = {};
      function add(display, score) {
        display = String(display || "").trim();
        if (display.length < 3) return;
        var key = display.toLowerCase();
        if (STOP[key]) return;
        if (!map[key]) map[key] = { term: display, score: 0 };
        map[key].score += score;
        if (/^[a-z]/.test(map[key].term) && /^[A-Z]/.test(display)) map[key].term = display;
      }
      var m;
      var quoteRe = /["“]([^"”]{3,40})["”]/g;
      while ((m = quoteRe.exec(text)) !== null) {
        if (m[1].trim().split(/\s+/).length <= 4) add(m[1], 6);
      }
      var phraseRe = /\b[A-Z][a-z]+(?:\s+(?:of|the|and|for)\s+[A-Z][a-z]+|\s+[A-Z][a-z]+)+\b/g;
      while ((m = phraseRe.exec(text)) !== null) add(m[0], 6);
      sentencesOf(text).forEach(function (s) {
        var toks = s.match(/[A-Za-z][A-Za-z'-]*/g) || [];
        toks.forEach(function (tok, i) {
          if (i > 0 && /^[A-Z][a-z]{2,}$/.test(tok)) add(tok, 4);
        });
      });
      var f = freqOf(wordsOf(text).filter(function (w) { return w.length >= 5 && !STOP[w]; }));
      Object.keys(f).forEach(function (w) {
        if (f[w] >= 2 || w.length >= 8) add(w, f[w] * 1.5 + Math.min(w.length, 12) * 0.2);
      });
      return Object.keys(map).map(function (k) { return map[k]; })
        .sort(function (a, b) { return b.score - a.score; });
    }
    function shuffle(arr) {
      for (var i = arr.length - 1; i > 0; i--) {
        var j = Math.floor(Math.random() * (i + 1)), t = arr[i];
        arr[i] = arr[j]; arr[j] = t;
      }
      return arr;
    }
    function build(text, wanted) {
      var cands = candidates(text);
      candidateCount = cands.length;
      var sents = sentencesOf(text).filter(function (s) {
        var n = wordsOf(s).length;
        return n >= 6 && n <= 40 && s.length <= 260;
      });
      sentenceCount = sents.length;
      var pool = shuffle(cands.slice(0, Math.max(wanted * 3, wanted + 10)))
        .concat(cands.slice(Math.max(wanted * 3, wanted + 10)));
      var usedSents = {}, chosenTerms = [], out = [];
      pool.forEach(function (cand) {
        if (out.length >= wanted) return;
        var key = cand.term.toLowerCase();
        var clash = chosenTerms.some(function (t) {
          return t.indexOf(key) >= 0 || key.indexOf(t) >= 0;
        });
        if (clash) return;
        var re = new RegExp("\\b" + escRe(cand.term).replace(/\s+/g, "\\s+") + "\\b", "gi");
        for (var i = 0; i < sents.length; i++) {
          if (usedSents[i]) continue;
          var matches = sents[i].match(re);
          if (!matches || matches.length !== 1) continue;
          var one = new RegExp("\\b" + escRe(cand.term).replace(/\s+/g, "\\s+") + "\\b", "i");
          var mm = one.exec(sents[i]);
          if (!mm) continue;
          usedSents[i] = true;
          chosenTerms.push(key);
          out.push({
            q: sents[i].slice(0, mm.index) + "__________" + sents[i].slice(mm.index + mm[0].length),
            a: mm[0]
          });
          break;
        }
      });
      return shuffle(out);
    }
    function quizText(withAnswers) {
      var lines = ["Fill in the blank quiz", ""];
      questions.forEach(function (q, i) { lines.push((i + 1) + ". " + q.q); });
      if (withAnswers) {
        lines.push("", "Answer key", "");
        questions.forEach(function (q, i) { lines.push((i + 1) + ". " + q.a); });
      }
      return lines.join("\n");
    }
    function generate() {
      var text = inp.value;
      questions = [];
      ansBox.hidden = true;
      revealBtn.textContent = "👁 Reveal answer key";
      if (!text.trim()) { box.hidden = true; return; }
      var wanted = clamp(Math.floor(+countInp.value) || 10, 1, 30);
      questions = build(text, wanted);
      if (!questions.length) {
        h.show(box, "<p class='note'>Could not make questions from that text yet. Paste a longer passage (several full sentences) with some repeated key terms or names.</p>");
        return;
      }
      var warn = questions.length < wanted
        ? "<p class='note'>Only " + questions.length + " good questions could be made from this text — paste more text for " + wanted + ".</p>" : "";
      h.show(box,
        h.statsRow([
          ["Questions", questions.length],
          ["Key terms found", candidateCount],
          ["Sentences scanned", sentenceCount]
        ]) + warn +
        "<ol style='margin:10px 0 0;padding-left:24px;line-height:1.7'>" +
        questions.map(function (q) { return "<li style='margin-bottom:10px'>" + h.esc(q.q) + "</li>"; }).join("") +
        "</ol>");
      h.show(ansBox,
        "<h4 style='margin:0 0 8px'>Answer key</h4><ol style='margin:0;padding-left:24px;line-height:1.7'>" +
        questions.map(function (q) { return "<li><strong>" + h.esc(q.a) + "</strong></li>"; }).join("") + "</ol>");
      ansBox.hidden = true;
    }
    var revealBtn = h.btn("👁 Reveal answer key", function () {
      if (!questions.length) throw new Error("Generate a quiz first.");
      ansBox.hidden = !ansBox.hidden;
      revealBtn.textContent = ansBox.hidden ? "👁 Reveal answer key" : "🙈 Hide answer key";
    }, "ghost");
    root.append(
      h.field("Your text", inp),
      h.row(h.field("Number of questions", countInp)),
      h.actions(
        h.btn("🎲 Generate / regenerate quiz", function () {
          if (!inp.value.trim()) throw new Error("Paste some text first.");
          generate();
        }),
        revealBtn,
        h.copyBtn(function () {
          if (!questions.length) throw new Error("Generate a quiz first.");
          return quizText(false);
        }, "Copy quiz"),
        h.copyBtn(function () {
          if (!questions.length) throw new Error("Generate a quiz first.");
          return quizText(true);
        }, "Copy with answers"),
        h.btn("Download .txt", function () {
          if (!questions.length) throw new Error("Generate a quiz first.");
          h.downloadText(quizText(true), "quiz.txt");
        }, "ghost")),
      box, ansBox,
      h.note("How it works: key terms are picked from capitalised names/phrases and frequent long words, then blanked out of a sentence they appear in — every question and answer comes from your own text. It runs in your browser with no AI model, so give the questions a quick check before sharing them with a class.")
    );
    countInp.addEventListener("change", generate);
    generate();
  });
})();
