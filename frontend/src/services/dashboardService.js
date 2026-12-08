import api from './api';

export const dashboardService = {
  async getAdminDashboard() {
    const response = await api.get('/admin/dashboard');
    return response.data;
  },

  async getManagerDashboard() {
    const response = await api.get('/manager/dashboard');
    return response.data;
  },

  async getDeveloperDashboard() {
    const response = await api.get('/developer/dashboard');
    return response.data;
  },

  async getTesterDashboard() {
    const response = await api.get('/tester/dashboard');
    return response.data;
  },

  async getRoleDashboard(role) {
    switch (role) {
      case 'Admin':
        return await this.getAdminDashboard();
      case 'Project Manager':
        return await this.getManagerDashboard();
      case 'Developer':
        return await this.getDeveloperDashboard();
      case 'Tester':
        return await this.getTesterDashboard();
      default:
        return null;
    }
  },
};

export default dashboardService;
