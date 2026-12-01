const menuData = {


  categories: [

    {
      id: "rolls",

      name: "Роллы",

      description:
        "Классические и фирменные роллы на любой вкус."
    },


    {
      id: "sets",

      name: "Сеты",

      description:
        "Большие наборы для компании, семьи или вечеринки."
    },


    {
      id: "sushi",

      name: "Суши",

      description:
        "Нежные суши с качественной рыбой и морепродуктами."
    },


    {
      id: "drinks",

      name: "Напитки",

      description:
        "Напитки, которые отлично сочетаются с суши."
    }

  ],


  products: [


    {
      id: "philadelphia",

      name: "Филадельфия",

      description:
        "Лосось, сливочный сыр, огурец, рис, нори.",

      price: 590,

      image:
        "images/rolls/philadelphia.jpg",

      category:
        "rolls",

      weight:
        "8 шт. / 250 г",

      available:
        true,

      badge:
        "Хит"
    },


    {
      id: "california",

      name: "Калифорния",

      description:
        "Снежный краб, авокадо, огурец, икра масаго.",

      price: 490,

      image:
        "images/rolls/california.jpg",

      category:
        "rolls",

      weight:
        "8 шт. / 230 г",

      available:
        true,

      badge:
        "Популярное"
    },


    {
      id: "salmon-maki",

      name: "Сяке Маки",

      description:
        "Нежный лосось, рис и нори.",

      price: 350,

      image:
        "images/rolls/salmon-maki.jpg",

      category:
        "rolls",

      weight:
        "8 шт. / 180 г",

      available:
        true
    },


    {
      id: "tempura-shrimp",

      name: "Эби Темпура",

      description:
        "Креветка темпура, сливочный сыр, огурец, соус спайси.",

      price: 540,

      image:
        "images/rolls/ebi-tempura.jpg",

      category:
        "rolls",

      weight:
        "8 шт. / 240 г",

      available:
        true,

      badge:
        "Новинка"
    },


    {
      id: "dragon-roll",

      name: "Дракон",

      description:
        "Угорь, сливочный сыр, огурец, соус унаги, кунжут.",

      price: 690,

      image:
        "images/rolls/dragon.jpg",

      category:
        "rolls",

      weight:
        "8 шт. / 260 г",

      available:
        true
    },


    {
      id: "spicy-salmon",

      name: "Спайси Лосось",

      description:
        "Лосось, острый соус, огурец, кунжут.",

      price: 520,

      image:
        "images/rolls/spicy-salmon.jpg",

      category:
        "rolls",

      weight:
        "8 шт. / 220 г",

      available:
        true
    },


    {
      id: "set-family",

      name: "Сет Семейный",

      description:
        "Филадельфия, Калифорния, Сяке Маки и роллы Темпура.",

      price: 1490,

      image:
        "images/sets/family.jpg",

      category:
        "sets",

      weight:
        "32 шт. / 900 г",

      available:
        true,

      badge:
        "Выгодно"
    },


    {
      id: "set-party",

      name: "Сет Большая Компания",

      description:
        "Ассорти из популярных роллов для большой компании.",

      price: 2190,

      image:
        "images/sets/party.jpg",

      category:
        "sets",

      weight:
        "48 шт. / 1,3 кг",

      available:
        true
    },


    {
      id: "set-classic",

      name: "Сет Классический",

      description:
        "Филадельфия, Калифорния и классические маки.",

      price: 1190,

      image:
        "images/sets/classic.jpg",

      category:
        "sets",

      weight:
        "24 шт. / 700 г",

      available:
        true,

      badge:
        "Хит"
    },


    {
      id: "set-mini",

      name: "Мини Сет",

      description:
        "Небольшой набор для одного или лёгкого ужина.",

      price: 790,

      image:
        "images/sets/mini.jpg",

      category:
        "sets",

      weight:
        "16 шт. / 450 г",

      available:
        true
    },


    {
      id: "sushi-salmon",

      name: "Суши с лососем",

      description:
        "Свежий лосось, рис, немного васаби.",

      price: 190,

      image:
        "images/sushi/salmon.jpg",

      category:
        "sushi",

      weight:
        "1 шт.",

      available:
        true
    },


    {
      id: "sushi-tuna",

      name: "Суши с тунцом",

      description:
        "Тунец, рис и нори.",

      price: 210,

      image:
        "images/sushi/tuna.jpg",

      category:
        "sushi",

      weight:
        "1 шт.",

      available:
        true
    },


    {
      id: "sushi-eel",

      name: "Суши с угрём",

      description:
        "Копчёный угорь, рис, соус унаги и кунжут.",

      price: 240,

      image:
        "images/sushi/eel.jpg",

      category:
        "sushi",

      weight:
        "1 шт.",

      available:
        true
    },


    {
      id: "sushi-shrimp",

      name: "Суши с креветкой",

      description:
        "Нежная креветка и японский рис.",

      price: 210,

      image:
        "img/sushi/shrimp.jpg",

      category:
        "sushi",

      weight:
        "1 шт.",

      available:
        true
    },


    {
      id: "cola",

      name: "Coca-Cola",

      description:
        "Газированный напиток.",

      price: 150,

      image:
        "images/drinks/cola.jpg",

      category:
        "drinks",

      weight:
        "0,5 л",

      available:
        true
    },


    {
      id: "sprite",

      name: "Sprite",

      description:
        "Освежающий газированный напиток.",

      price: 150,

      image:
        "images/drinks/sprite.jpg",

      category:
        "drinks",

      weight:
        "0,5 л",

      available:
        true
    },


    {
      id: "water",

      name: "Вода",

      description:
        "Питьевая негазированная вода.",

      price: 100,

      image:
        "images/drinks/water.jpg",

      category:
        "drinks",

      weight:
        "0,5 л",

      available:
        true
    }

  ],


  promocodes: [

    {
      code: "WELCOME",

      type: "percent",

      value: 10
    },


    {
      code: "SUSHI500",

      type: "fixed",

      value: 500
    }

  ]

};
