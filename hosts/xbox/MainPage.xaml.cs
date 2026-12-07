// SPDX-License-Identifier: BSD-2-Clause

using Microsoft.Web.WebView2.Core;
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Linq;
using System.Threading.Tasks;
using Windows.System;
using Windows.UI.Core;
using Windows.UI.Xaml;
using Windows.UI.Xaml.Controls;
using Windows.UI.Xaml.Input;

namespace Gallery
{
  public sealed partial class MainPage : Page
  {
    private const string GalleryHost = "gallery.sveltetv.example";
    private const string GalleryUrl = "https://" + GalleryHost + "/index.html";

    private readonly Dictionary<VirtualKey, string> heldKeys = new Dictionary<VirtualKey, string>();
    private Task input = Task.CompletedTask;
    private ulong? galleryNavigation;
    private bool galleryReady;
    private DateTime lastReload = DateTime.MinValue;

    public MainPage()
    {
      InitializeComponent();
      Loaded += OnLoaded;
      Window.Current.Activated += OnWindowActivated;
    }

    private async void OnLoaded(object sender, RoutedEventArgs args)
    {
      Loaded -= OnLoaded;
      InputSink.Focus(FocusState.Programmatic);

      try
      {
        await GalleryView.EnsureCoreWebView2Async();
        var core = GalleryView.CoreWebView2;
        if (core == null) throw new InvalidOperationException("CoreWebView2 is unavailable.");

        // Same-origin module and font requests work without exposing package files to other origins.
        core.SetVirtualHostNameToFolderMapping(GalleryHost, "Gallery", CoreWebView2HostResourceAccessKind.Deny);
        core.NavigationStarting += OnNavigationStarting;
        core.NavigationCompleted += OnNavigationCompleted;
        core.ProcessFailed += OnProcessFailed;
        // window.open skips NavigationStarting.
        core.NewWindowRequested += (view, request) => request.Handled = true;
        GalleryView.Source = new Uri(GalleryUrl);
      }
      catch (Exception error)
      {
        Debug.WriteLine(error);
        ShowError($"Could not start WebView2: {error.Message}");
      }
    }

    private void OnNavigationStarting(CoreWebView2 sender, CoreWebView2NavigationStartingEventArgs args)
    {
      if (!IsGallery(args.Uri))
      {
        args.Cancel = true;
        return;
      }

      galleryNavigation = args.NavigationId;
      galleryReady = false;
      heldKeys.Clear();
    }

    // Match the origin, not GalleryUrl: the router keeps its location in the hash, which a reload keeps.
    private static bool IsGallery(string uri) =>
      Uri.TryCreate(uri, UriKind.Absolute, out var url) && url.Scheme == Uri.UriSchemeHttps && url.Host == GalleryHost;

    private void OnNavigationCompleted(CoreWebView2 sender, CoreWebView2NavigationCompletedEventArgs args)
    {
      if (args.NavigationId != galleryNavigation) return;

      if (args.IsSuccess) galleryReady = true;
      else ShowError($"Could not load the packaged gallery: {args.WebErrorStatus}");
    }

    private void OnProcessFailed(CoreWebView2 sender, CoreWebView2ProcessFailedEventArgs args)
    {
      var kind = args.ProcessFailedKind;
      if (kind == CoreWebView2ProcessFailedKind.BrowserProcessExited)
      {
        ShowError("WebView2 stopped. Quit and reopen the gallery.");
        return;
      }

      // Relaunching from Home resumes this page with the dead view, so recover here. The page
      // reloads itself after a GPU process exit. A failure during a reload is the same incident,
      // and that navigation's result reports it.
      if (kind != CoreWebView2ProcessFailedKind.RenderProcessExited || !galleryReady) return;

      // A gallery that fails again straight after loading would otherwise reload forever.
      var now = DateTime.UtcNow;
      if (now - lastReload < TimeSpan.FromMinutes(1))
      {
        ShowError($"The gallery stopped again: {kind}");
        return;
      }

      lastReload = now;
      galleryReady = false;
      sender.Reload();
    }

    private void ShowError(string message)
    {
      galleryReady = false;
      heldKeys.Clear();
      GalleryView.Visibility = Visibility.Collapsed;
      ErrorMessage.Text = message;
      ErrorMessage.Visibility = Visibility.Visible;
    }

    private void OnWindowActivated(object sender, WindowActivatedEventArgs args)
    {
      if (args.WindowActivationState == CoreWindowActivationState.Deactivated)
      {
        var releasedKeys = heldKeys.Values.Distinct().ToArray();
        heldKeys.Clear();
        foreach (var key in releasedKeys) QueueKey("keyup", key, false);
      }
      else
      {
        InputSink.Focus(FocusState.Programmatic);
      }
    }

    private void OnPreviewKeyDown(object sender, KeyRoutedEventArgs args) => HandleKey(args, true);

    private void OnPreviewKeyUp(object sender, KeyRoutedEventArgs args) => HandleKey(args, false);

    private void HandleKey(KeyRoutedEventArgs args, bool down)
    {
      var key = DomKey(args.OriginalKey) ?? DomKey(args.Key);
      if (key == null) return;

      // Handling B here also suppresses UWP's BackRequested fallback.
      args.Handled = true;
      if (!galleryReady) return;

      var source = args.OriginalKey == VirtualKey.None ? args.Key : args.OriginalKey;
      if (down)
      {
        bool repeat = heldKeys.ContainsValue(key);
        heldKeys[source] = key;
        QueueKey("keydown", key, repeat);
      }
      else if (heldKeys.Remove(source) && !heldKeys.ContainsValue(key))
      {
        QueueKey("keyup", key, false);
      }
    }

    private static string DomKey(VirtualKey key)
    {
      switch (key)
      {
        case VirtualKey.GamepadDPadUp:
        case VirtualKey.GamepadLeftThumbstickUp:
        case VirtualKey.NavigationUp:
        case VirtualKey.Up: return "ArrowUp";
        case VirtualKey.GamepadDPadDown:
        case VirtualKey.GamepadLeftThumbstickDown:
        case VirtualKey.NavigationDown:
        case VirtualKey.Down: return "ArrowDown";
        case VirtualKey.GamepadDPadLeft:
        case VirtualKey.GamepadLeftThumbstickLeft:
        case VirtualKey.NavigationLeft:
        case VirtualKey.Left: return "ArrowLeft";
        case VirtualKey.GamepadDPadRight:
        case VirtualKey.GamepadLeftThumbstickRight:
        case VirtualKey.NavigationRight:
        case VirtualKey.Right: return "ArrowRight";
        case VirtualKey.GamepadA:
        case VirtualKey.NavigationAccept:
        case VirtualKey.Select:
        case VirtualKey.Space:
        case VirtualKey.Enter: return "Enter";
        case VirtualKey.GamepadB:
        case VirtualKey.NavigationCancel:
        case VirtualKey.GoBack:
        case VirtualKey.Escape:
        case VirtualKey.Back: return "Backspace";
        default: return null;
      }
    }

    private void QueueKey(string type, string key, bool repeat)
    {
      input = DispatchKeyAfterAsync(input, galleryNavigation, type, key, repeat);
    }

    private async Task DispatchKeyAfterAsync(Task previous, ulong? navigation, string type, string key, bool repeat)
    {
      // Keep keyup behind its keydown, even if WebView2 hasn't finished the first script yet.
      await previous;
      if (!galleryReady || navigation != galleryNavigation) return;

      try
      {
        await GalleryView.ExecuteScriptAsync($"document.dispatchEvent(new KeyboardEvent(\"{type}\", " +
          $"{{ key: \"{key}\", bubbles: true, cancelable: true, repeat: {(repeat ? "true" : "false")} }}));");
      }
      catch (Exception error)
      {
        // A dead page is recovered by OnProcessFailed; one lost key isn't worth an error screen.
        Debug.WriteLine(error);
      }
    }
  }
}
