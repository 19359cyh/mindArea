import App from '../App.jsx'
import { MindHandController } from './MindHandController.jsx'

export function MainScreen() {
  return (
    <>
      <App showPureMindButton={false} enableMindDragging />
      <MindHandController />
    </>
  )
}