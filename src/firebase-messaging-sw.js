importScripts('https://www.gstatic.com/firebasejs/12.17.1/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/12.17.1/firebase-messaging-compat.js');

firebase.initializeApp({
  apiKey: 'AIzaSyD8NvV1aAaNMenT5oO6AdbnKQtubCtRqww',
  authDomain: 'vision-tlsg.firebaseapp.com',
  projectId: 'vision-tlsg',
  messagingSenderId: '863246292699',
  appId: '1:863246292699:web:6103b454153b759f719efe'
});

const messaging = firebase.messaging();

messaging.onBackgroundMessage((payload) => {
  const notificationTitle = payload.notification?.title || 'Nueva notificación';
  const notificationOptions = {
    body: payload.notification?.body,
    // icon: '/assets/z-logo.png'
  };
  self.registration.showNotification(notificationTitle, notificationOptions);
});