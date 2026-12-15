import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import 'animate.css'
import './index.css'
import App from './App.jsx'
// import { MainScreen } from './showminds/MainScreen.jsx'
import { Infotv } from './screen/InfoTv.jsx'

const root = createRoot(document.getElementById('root'))

const renderApp = () => {
  // const screen =
  //   window.location.hash === '#1' ? (
  //     <Infotv />
  //   ) : window.location.hash === '#0' ? (
  //     <MainScreen />
  //   ) : (
  //     <App />
  //   )

  const screen =
    window.location.hash === '#1' ? (
      <Infotv />
    ) : (
      <App />
    )

  root.render(<StrictMode>{screen}</StrictMode>)
  // root.render(<StrictMode><App/></StrictMode>)
}

window.addEventListener('hashchange', renderApp)
renderApp()
