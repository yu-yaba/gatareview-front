import { toast, ToastOptions, Flip } from 'react-toastify';
import 'react-toastify/dist/ReactToastify.css';

// react-toastify 9 が持つ既定値は、React 19 では使われない。必要な値はすべてここに書く。
// 例えば theme がないと、白い文字だけが背景なしで表示され、読めない。
const defaults: ToastOptions = {
  position: 'top-right',
  theme: 'light',
  role: 'alert',
  autoClose: 5000,
  hideProgressBar: true,
  closeOnClick: true,
  pauseOnHover: true,
  pauseOnFocusLoss: true,
  draggable: true,
  draggablePercent: 80,
  draggableDirection: 'x',
  progress: undefined,
  transition: Flip,
};

export const success = (message: string, options: ToastOptions = {}) => {
  toast.success(message, { ...defaults, ...options });
};

export const info = (message: string, options: ToastOptions = {}) => {
  toast.info(message, { ...defaults, ...options });
};

export const warn = (message: string, options: ToastOptions = {}) => {
  toast.warn(message, { ...defaults, ...options });
};

export const error = (message: string, options: ToastOptions = {}) => {
  toast.error(message, { ...defaults, ...options });
};
