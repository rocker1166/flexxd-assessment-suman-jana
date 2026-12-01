'use strict';

const { createApp } = require('./app');

const port = process.env.PORT || 3000;
createApp().app.listen(port, () => console.log(`listening on http://localhost:${port}`));
