const config = {
    apiKey: 'AIzaSyBcSna5ui7yXNtUce4LHx-SZEUhtZWXv4M',
    authDomain: 'chat-preset.firebaseapp.com',
    projectId: 'chat-preset',
    storageBucket: 'chat-preset.appspot.com',
    messagingSenderId: '277796601876',
    appId: '1:277796601876:web:06af991cb25f3bc9c1a701'
};

export async function connectPresetFirebase() {
    const [appModule, firestore] = await Promise.all([
        import('https://www.gstatic.com/firebasejs/9.15.0/firebase-app.js'),
        import('https://www.gstatic.com/firebasejs/9.15.0/firebase-firestore.js')
    ]);
    const app = appModule.getApps()[0] ?? appModule.initializeApp(config);
    return { app, firestore, db: firestore.getFirestore(app) };
}
