// SPDX-License-Identifier: BSD-2-Clause

using Windows.ApplicationModel.Activation;
using Windows.UI.ViewManagement;
using Windows.UI.Xaml;

namespace Gallery
{
  public sealed partial class App : Application
  {
    public App()
    {
      InitializeComponent();
      RequiresPointerMode = ApplicationRequiresPointerMode.WhenRequested;
    }

    protected override void OnLaunched(LaunchActivatedEventArgs args)
    {
      if (args.PrelaunchActivated) return;

      ApplicationView.GetForCurrentView().SetDesiredBoundsMode(ApplicationViewBoundsMode.UseCoreWindow);
      if (Window.Current.Content == null) Window.Current.Content = new MainPage();
      Window.Current.Activate();
    }
  }
}
