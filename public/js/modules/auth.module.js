// =====================================================================
// MODULE: ĐĂNG NHẬP & ĐĂNG KÝ TÀI KHOẢN BẢO MẬT (SQLITE AUTH)
// =====================================================================

import { $id, persistCurrentUser, toast } from '../state.js';
import { apiService } from '../services/api.service.js';

let isRegisterMode = false;

export const authModule = {
  toggleMode() {
    isRegisterMode = !isRegisterMode;
    $id('reg-fields').classList.toggle('hidden', !isRegisterMode);
    $id('auth-title').textContent = isRegisterMode ? 'Tạo tài khoản mới' : 'Đăng nhập hệ thống';
    $id('auth-submit-btn').textContent = isRegisterMode ? 'Đăng ký' : 'Đăng nhập';
    $id('auth-switch-label').textContent = isRegisterMode ? 'Đã có tài khoản?' : 'Chưa có tài khoản?';
    $id('auth-switch-btn').textContent = isRegisterMode ? 'Đăng nhập' : 'Đăng ký mới';
  },

  openLogin() {
    if (isRegisterMode) this.toggleMode();
    $id('auth-email').value = '';
    $id('auth-pw').value = '';
  },

  openRegister() {
    if (!isRegisterMode) this.toggleMode();
  },

  async submit(e, onAuthDone) {
    e.preventDefault();
    const email = $id('auth-email').value.trim();
    const password = $id('auth-pw').value;
    const remember = $id('auth-remember')?.checked ?? true;

    try {
      const res = isRegisterMode
        ? await apiService.register({
            full_name: $id('auth-fullname').value.trim(),
            email,
            password,
            mssv: $id('auth-mssv').value.trim(),
            department: $id('auth-dept').value.trim(),
          })
        : await apiService.login({ email, password });

      persistCurrentUser(res.user, res.token, remember);
      $id('auth-pw').value = '';
      toast(`Xin chào ${res.user.full_name}`);
      onAuthDone?.();
    } catch (err) {
      toast(err.message || 'Không thể xác thực tài khoản');
    }
  },
};
