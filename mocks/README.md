# Mock модели

Контракт соответствует разделу 2.5 документа: полный текст → include/exclude.
~~~sh
npm run mock:model
npm run mock:demo -- "Есть яйца и лук, без молока"
~~~
Веб-приложение с отдельным mock: npm run dev.

MODEL_MOCK_MODE: normal, unavailable, timeout, invalid-response. В разработке задать режим в .env и перезапустить npm run dev. Для timeout значение MODEL_MOCK_DELAY_MS должно превышать MODEL_TIMEOUT_MS.

Детерминированные правила покрывают выбранные фразы и падежные формы. Сложные отрицания, опечатки и неоднозначность настоящей модели оцениваются отдельно. Mock не обучался и не генерирует рецепты.

mocks/frontend/ingredient-resolution.json — примеры успешного, пустого, неизвестного и конфликтующего результата по текущему контракту. Пересобрать: npm run mock:fixtures.

Для подключения настоящего сервиса изменить MODEL_URL. Спецификация: contracts/model.openapi.json; памятка: docs/model-integration.md.

